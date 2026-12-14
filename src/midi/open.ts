import type { MidiSong } from './timeline'

export type MidiDocument = MidiSong & { binary: ArrayBuffer }

export function midiWorker() {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
}

// A restore owns one worker and submits one file at a time.
export async function openMidi(blob: Blob, shared?: Worker): Promise<MidiDocument> {
  if (blob.size === 0 || blob.size > 2 * 1024 * 1024) throw new Error('badMidi')
  const data = await blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const worker = shared ?? midiWorker()
    const cleanup = () => {
      window.clearTimeout(timeout)
      worker.onmessage = null
      worker.onerror = null
      if (!shared) worker.terminate()
    }
    const timeout = window.setTimeout(() => { cleanup(); reject(new Error(shared ? 'midiInterrupted' : 'badMidi')) }, 5000)
    worker.onmessage = event => {
      cleanup()
      if (event.data.song) resolve(event.data.song)
      else reject(new Error(event.data.error))
    }
    worker.onerror = () => { cleanup(); reject(new Error(shared ? 'midiInterrupted' : 'badMidi')) }
    worker.postMessage(data, [data])
  })
}
