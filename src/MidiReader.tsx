import { keySignatureLabel } from './music'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { MidiDocument } from './midi/open'
import { createAudioPlayer, type MidiAudioPlayer } from './midi/audio'
import { updateBpm, updateMuted, validBpm } from './score'
import { t } from './messages'

const gm = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth FX', 'Ethnic', 'Percussion', 'FX']

function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

export type SongSettings = { id?: string; bpm?: number; muted?: number[] }

// Saved channels that the song no longer contains are ignored.
function savedMuted(song: MidiDocument, settings: SongSettings) {
  const present = song.channels.map(({ channel }) => channel)
  return Array.isArray(settings.muted) ? settings.muted.filter(channel => present.includes(channel)) : []
}

export function MidiReader({ song, renderScore, settings, partNames }: {
  song: MidiDocument; settings: SongSettings; partNames?: string[]; renderScore?: (position: number) => ReactNode
}) {
  const [position, setPosition] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [audioEnabled, setAudioEnabled] = useState(true)
  const [loadingAudio, setLoadingAudio] = useState(false)
  const [audioError, setAudioError] = useState(false)
  const fifths = song.armature ?? song.keySignature?.key
  const [muted, setMuted] = useState<number[]>(() => savedMuted(song, settings))
  const [partsError, setPartsError] = useState(false)
  const savedBpm = validBpm(settings.bpm, song.initialBpm) ? settings.bpm : song.initialBpm
  const [bpm, setBpm] = useState(savedBpm)
  const [tempoError, setTempoError] = useState(false)
  const [draft, setDraft] = useState<string>()
  const rate = bpm / song.initialBpm
  const minBpm = Math.ceil(song.initialBpm / 2)
  const maxBpm = song.initialBpm * 2
  const [volume, setVolume] = useState(65)
  const audio = useRef<MidiAudioPlayer | undefined>(undefined)
  const initialization = useRef<AbortController | undefined>(undefined)
  const scrubbing = useRef(false)
  const [seekRevision, setSeekRevision] = useState(0)
  const currentLine = useRef<HTMLParagraphElement>(null)
  let low = 0
  let high = song.lines.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (song.lines[middle].time <= position) low = middle + 1
    else high = middle
  }
  const active = low - 1
  const introSeconds = song.lines.length ? Math.ceil((song.lines[0].time - position) / rate) : 0

  const pause = useCallback(() => {
    scrubbing.current = false
    audio.current?.pause()
    setPlaying(false)
  }, [])

  useEffect(() => {
    scrubbing.current = false
    setMuted(savedMuted(song, settings))
    setPartsError(false)
    setTempoError(false)
    setDraft(undefined)
    setPosition(0)
    setPlaying(false)
    return () => {
      initialization.current?.abort()
      initialization.current = undefined
      audio.current?.dispose()
      audio.current = undefined
    }
    // Saved settings apply when a song opens; later changes are kept locally.
  }, [song])

  useEffect(() => { setBpm(savedBpm) }, [savedBpm, song])
  useEffect(() => { audio.current?.setRate(rate) }, [rate])

  function changeBpm(value: number) {
    if (!validBpm(value, song.initialBpm)) return
    setBpm(value)
    setTempoError(false)
    if (!settings.id) { setTempoError(true); return }
    void updateBpm(settings.id, value, song.initialBpm).catch(() => setTempoError(true))
  }

  function changeMuted(channel: number, silent: boolean) {
    const next = silent ? [...muted, channel].sort((a, b) => a - b) : muted.filter(value => value !== channel)
    setMuted(next)
    audio.current?.mute(channel, silent)
    setPartsError(false)
    if (!settings.id) { setPartsError(true); return }
    void updateMuted(settings.id, next).catch(() => setPartsError(true))
  }

  useEffect(() => {
    if (!playing) return
    const started = performance.now()
    const origin = position
    const player = audioEnabled ? audio.current : undefined
    const frame = window.setInterval(() => {
      if (scrubbing.current) return
      const next = Math.min(song.duration,
        player ? player.time() : origin + (performance.now() - started) * rate / 1000)
      setPosition(next)
      if (next >= song.duration || player?.ended()) {
        setPosition(song.duration)
        pause()
      }
    }, 50)
    return () => window.clearInterval(frame)
    // Position changes every frame. Resume starts a fresh clock from the selected position.
  }, [playing, song, audioEnabled, pause, seekRevision, rate])

  useEffect(() => {
    const pauseOnHide = () => { if (document.hidden) pause() }
    document.addEventListener('visibilitychange', pauseOnHide)
    return () => document.removeEventListener('visibilitychange', pauseOnHide)
  }, [pause])

  function seek(target: number) {
    setPosition(target)
    if (!playing || scrubbing.current) return
    if (target >= song.duration) { pause(); return }
    if (audioEnabled) audio.current?.seek(target)
    setSeekRevision(value => value + 1)
  }

  async function togglePlayback() {
    if (playing) { pause(); return }
    const start = position >= song.duration ? 0 : position
    setAudioError(false)
    if (!audioEnabled) {
      setPosition(start)
      setPlaying(true)
      return
    }

    let controller = initialization.current
    let timeout: number | undefined
    try {
      if (!audio.current) {
        controller = new AbortController()
        initialization.current = controller
        timeout = window.setTimeout(() => controller!.abort(), 30000)
        setLoadingAudio(true)
        audio.current = await createAudioPlayer(song.binary, controller.signal)
        if (rate !== 1) audio.current.setRate(rate)
        audio.current.setVolume(volume / 100)
      }
      if (document.hidden) { audio.current.pause(); return }
      for (const channel of muted) audio.current.mute(channel, true)
      await audio.current.play(start)
      setPosition(start)
      setPlaying(true)
    } catch {
      if (controller === initialization.current) {
        audio.current?.dispose()
        audio.current = undefined
        initialization.current = undefined
        setAudioError(true)
      }
    } finally {
      window.clearTimeout(timeout)
      if (controller === initialization.current || initialization.current === undefined) setLoadingAudio(false)
    }
  }

  useEffect(() => {
    currentLine.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active])

  return (
    <section className="midi-reader" aria-label={t(renderScore ? 'mxlScore' : 'lyrics')}>
      <div className="music-tools">
        <p className="midi-mode">{t(renderScore ? 'mxlPlayback' : audioEnabled ? 'audioMode' : 'lyricsMode')}</p>
        {song.channels.length > 0 && <details name="music-tools">
          <summary>{t('parts')}{muted.length > 0 && ' · ' + (song.channels.length - muted.length) + '/' + song.channels.length}</summary>
          <div className="part-panel">{song.channels.map(({ channel, programs }) => (
            <label key={channel}><input type="checkbox" checked={!muted.includes(channel)} disabled={loadingAudio}
              onChange={event => changeMuted(channel, !event.target.checked)} />
              {partNames?.[channel] || <>{t('channel', { number: channel + 1 })} · {channel === 9 ? t('drums')
                : programs.map(program => gm[program >> 3] + ' ' + (program + 1)).join(', ')}</>}
            </label>
          ))}</div>
        </details>}
        <details name="music-tools"><summary>{t('keyDetails')}</summary>
          <div className="part-panel">
            {fifths !== undefined && <div>{t('signature')} · {Math.abs(fifths)}{fifths < 0 ? '♭' : fifths > 0 ? '♯' : ''}</div>}
            {song.keySignature && <div>{t('declared')} · {keySignatureLabel(song.keySignature)}</div>}
            <div>{t('estimated')} · {keySignatureLabel(song.estimate) || t('uncertain')}</div>
          </div>
        </details>
      </div>
      {tempoError && <p className="notice" role="alert">{t('tempoError')}</p>}
      {partsError && <p className="notice" role="alert">{t('partsError')}</p>}
      {audioError && <p className="notice" role="alert">{t('audioError')}</p>}
      {renderScore ? renderScore(position) : <div className="lyrics-stage">
        <div className="lyric-lines">
          {song.lines.length === 0 ? <p>{t('noLyrics')}</p> : song.lines.map((line, index) => (
            <p key={index} className={index === active ? 'lyric-line current-line' : 'lyric-line'}
              aria-current={index === active ? 'true' : undefined}
              ref={index === active ? currentLine : undefined}>{line.text}</p>
          ))}
        </div>
        {playing && introSeconds > 0 && (
          <div className="lyrics-countdown" role="status"
            aria-label={t('lyricsIntro', { seconds: introSeconds })}>
            <span key={introSeconds} className="countdown-number" aria-hidden="true">{introSeconds}</span>
          </div>
        )}
      </div>}
      <div className="midi-controls">
        <div className="audio-options">
          <label><input type="checkbox" checked={audioEnabled} disabled={playing || loadingAudio}
            onChange={event => { pause(); setAudioEnabled(event.target.checked) }} />{t('audioEnabled')}</label>
          <div className="tempo-control">
            <label>{t('initialBpm')}
              <input type="number" inputMode="numeric" min={minBpm} max={maxBpm} step={1}
                disabled={loadingAudio} value={draft ?? bpm}
                onChange={event => {
                  const input = event.currentTarget
                  setDraft(input.value)
                  changeBpm(input.valueAsNumber)
                }}
                onBlur={() => setDraft(undefined)}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
            </label>
            <button type="button" className="plain-button" disabled={loadingAudio || rate === 1}
              aria-label={t('resetTempo')} title={t('resetTempo')}
              onClick={() => { setDraft(undefined); changeBpm(song.initialBpm) }}>↺ {song.initialBpm}</button>
          </div>
          {audioEnabled && <label>{t('volume')}
            <input type="range" min={0} max={100} value={volume} disabled={loadingAudio}
              onChange={event => {
                const value = Number(event.target.value)
                setVolume(value)
                audio.current?.setVolume(value / 100)
              }} />
          </label>}
        </div>
        <label>{t('position')}
          <input type="range" disabled={loadingAudio} min={0} max={song.duration / rate} step={0.05} value={position / rate}
            onPointerDown={event => {
              if (!playing || !event.isPrimary) return
              event.currentTarget.setPointerCapture(event.pointerId)
              scrubbing.current = true
              if (audioEnabled) audio.current?.hold()
            }}
            onLostPointerCapture={event => {
              if (!scrubbing.current) return
              scrubbing.current = false
              seek(event.currentTarget.valueAsNumber * rate)
            }}
            onChange={event => seek(event.currentTarget.valueAsNumber * rate)} />
        </label>
        <div className="midi-transport">
          <output>{timestamp(position / rate)} / {timestamp(song.duration / rate)}</output>
          <button type="button" className="primary-button"
            disabled={loadingAudio || (!audioEnabled && !song.lines.length && !renderScore)}
            onClick={() => void togglePlayback()}>
            {t(loadingAudio ? 'loadingAudio' : playing ? 'pauseLyrics' : 'startLyrics')}
          </button>
        </div>
      </div>
    </section>
  )
}
