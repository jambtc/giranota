import type { Sequencer, WorkletSynthesizer } from 'spessasynth_lib'
import workletUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'

const soundBankParts = ['/audio/generaluser-gs.part1.sf2', '/audio/generaluser-gs.part2.sf2']

async function loadSoundBank(signal: AbortSignal) {
  const parts = await Promise.all(soundBankParts.map(async url => {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('Sound bank unavailable')
    return new Uint8Array(await response.arrayBuffer())
  }))
  const bank = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0))
  let offset = 0
  for (const part of parts) {
    bank.set(part, offset)
    offset += part.byteLength
  }
  return bank.buffer
}

export type MidiAudioPlayer = {
  play: (position: number) => Promise<void>
  hold: () => void
  seek: (position: number) => void
  pause: () => void
  time: () => number
  ended: () => boolean
  mute: (channel: number, muted: boolean) => void
  setRate: (rate: number) => void
  setVolume: (volume: number) => void
  dispose: () => void
}

export async function createAudioPlayer(binary: ArrayBuffer, signal: AbortSignal): Promise<MidiAudioPlayer> {
  const context = new AudioContext()
  let synth: WorkletSynthesizer | undefined
  let sequencer: Sequencer | undefined
  let disposed = false
  const gain = context.createGain()
  gain.gain.value = 0.65
  gain.connect(context.destination)

  function dispose() {
    if (disposed) return
    disposed = true
    sequencer?.pause()
    synth?.destroy()
    gain.disconnect()
    void context.close().catch(() => undefined)
  }

  signal.addEventListener('abort', dispose, { once: true })
  try {
    // Unlock the audio context in the user's click before loading any resources.
    const resume = context.resume()
    const [{ WorkletSynthesizer, Sequencer }, bank] = await Promise.all([
      import('spessasynth_lib'),
      loadSoundBank(signal),
      resume,
    ])
    signal.throwIfAborted()
    await context.audioWorklet.addModule(workletUrl)
    signal.throwIfAborted()
    synth = new WorkletSynthesizer(context)
    synth.connect(gain)
    await synth.isReady
    await synth.soundBankManager.addSoundBank(bank, 'generaluser')
    signal.throwIfAborted()
    sequencer = new Sequencer(synth)
    sequencer.skipToFirstNoteOn = false
    sequencer.loopCount = 0
    sequencer.autoNextSong = false
    const sequence = sequencer

    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        sequence.eventHandler.removeEvent('songChange', 'ready')
        sequence.eventHandler.removeEvent('midiError', 'ready')
        signal.removeEventListener('abort', abort)
      }
      const abort = () => { cleanup(); reject(new Error('Audio cancelled')) }
      sequence.eventHandler.addEvent('songChange', 'ready', () => { cleanup(); resolve() })
      sequence.eventHandler.addEvent('midiError', 'ready', error => { cleanup(); reject(error) })
      signal.addEventListener('abort', abort, { once: true })
      sequence.loadNewSongList([{ binary: binary.slice(0) }])
    })
    signal.throwIfAborted()

    return {
      async play(position) {
        if (disposed) throw new Error('Audio player closed')
        await context.resume()
        signal.throwIfAborted()
        sequence.currentTime = position
        sequence.play()
      },
      hold: () => sequence.pause(),
      seek(position) {
        sequence.currentTime = position
        sequence.play()
      },
      pause() {
        sequence.pause()
        void context.suspend().catch(() => undefined)
      },
      mute(channel, muted) {
        synth!.midiChannels[channel]?.setSystemParameter('isMuted', muted)
        if (muted) synth!.controllerChange(channel, 120, 0)
      },
      time: () => Math.max(0, sequence.currentTime),
      ended: () => sequence.isFinished,
      setRate: rate => { sequence.playbackRate = rate },
      setVolume: volume => { gain.gain.value = volume },
      dispose,
    }
  } catch (error) {
    signal.removeEventListener('abort', dispose)
    dispose()
    throw error
  }
}
