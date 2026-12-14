import { analyze } from './analysis'
import { parseMidi } from 'midi-file'

export type LyricLine = { time: number; text: string }
export type KeySignature = { key: number; scale: number }
export type MidiSong = ReturnType<typeof analyze> & { armature?: number; duration: number; initialBpm: number; lines: LyricLine[]; keySignature?: KeySignature }
type TimedEvent = import('midi-file').MidiEvent & { tick: number; type: string; text?: string; microsecondsPerBeat?: number; key?: number; scale?: number }

export function parseSong(data: Uint8Array): MidiSong {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tag = (offset: number) => String.fromCharCode(...data.slice(offset, offset + 4))
  if (data.length < 14 || data.length > 2 * 1024 * 1024 || tag(0) !== 'MThd' || view.getUint32(4) !== 6) {
    throw new Error('badMidi')
  }
  const format = view.getUint16(8)
  const trackCount = view.getUint16(10)
  const ppq = view.getUint16(12)
  if (format > 1 || ppq === 0 || (ppq & 0x8000)) throw new Error('unsupportedMidi')
  if (!trackCount || trackCount > 64 || (format === 0 && trackCount !== 1)) throw new Error('badMidi')
  let offset = 14
  for (let track = 0; track < trackCount; track++) {
    if (offset + 8 > data.length || tag(offset) !== 'MTrk') throw new Error('badMidi')
    offset += 8 + view.getUint32(offset + 4)
    if (offset > data.length) throw new Error('badMidi')
  }
  // Some KAR exporters append one NUL byte after all declared tracks.
  if (offset !== data.length && !(data.length === offset + 1 && data[offset] === 0)) throw new Error('badMidi')

  const midi = parseMidi(data.subarray(0, offset))
  let count = 0
  let finalTick = 0
  const tracks: TimedEvent[][] = midi.tracks.map(track => {
    let tick = 0
    return track.map(event => {
      count++
      if (!Number.isSafeInteger(event.deltaTime) || event.deltaTime < 0) throw new Error('badMidi')
      tick += event.deltaTime
      if (count > 100_000 || !Number.isSafeInteger(tick)) throw new Error('badMidi')
      finalTick = Math.max(finalTick, tick)
      return { tick, ...event } as TimedEvent
    })
  })
  const tempos = tracks.flat().filter(event => event.type === 'setTempo').sort((a, b) => a.tick - b.tick)
  let initialBpm = 120
  const points = [{ tick: 0, seconds: 0, tempo: 500_000 }]
  for (const event of tempos) {
    const previous = points[points.length - 1]
    const tempo = event.microsecondsPerBeat!
    if (!Number.isInteger(tempo) || tempo <= 0) throw new Error('badMidi')
    if (event.tick === 0) initialBpm = Math.round(60_000_000 / tempo)
    const seconds = previous.seconds + (event.tick - previous.tick) * previous.tempo / ppq / 1_000_000
    points.push({ tick: event.tick, seconds, tempo })
  }
  function time(tick: number) {
    let low = 0
    let high = points.length
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2)
      if (points[middle].tick <= tick) low = middle
      else high = middle
    }
    const point = points[low]
    return point.seconds + (tick - point.tick) * point.tempo / ppq / 1_000_000
  }

  const duration = time(finalTick)
  if (!Number.isFinite(duration) || duration <= 0 || duration > 4 * 60 * 60) throw new Error('badMidi')

  // Prefer one lyric track to avoid duplicating multiple vocal parts.
  let lyrics: TimedEvent[] = tracks.map(track => track.filter(event => event.type === 'lyrics'))
    .sort((a, b) => b.length - a.length)[0]
  if (!lyrics?.length) {
    lyrics = tracks.map(track => {
      const text = track.filter(event => event.type === 'text')
      const karaoke = text.some(event => /^@K/i.test(event.text || '') || /[\\/\r\n]/.test(event.text || ''))
      return karaoke ? text : []
    }).sort((a, b) => b.length - a.length)[0]
  }

  const lines: LyricLine[] = []
  let current: LyricLine | undefined
  let characters = 0
  const content = (lyrics || []).filter(event => event.text?.trim() && !event.text.startsWith('@'))
  // Some whole-line MIDI lyrics use a leading '<' on every line.
  const angleLines = content.length > 1 && content.every(event => event.text!.startsWith('<'))
  for (const event of lyrics || []) {
    const raw = event.text || ''
    if (raw.startsWith('@')) continue
    const bytes = Uint8Array.from(angleLines && raw.startsWith('<') ? '\r' + raw.slice(1) : raw,
      character => character.charCodeAt(0))
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes)
    }
    characters += text.length
    if (characters > 100_000) throw new Error('badMidi')
    for (const part of text.split(/([\\/\r\n])/)) {
      if (/^[\\/\r\n]$/.test(part)) {
        current = undefined
      } else if (part) {
        const cleaned = part.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
        if (!cleaned) continue
        if (!current) {
          current = { time: time(event.tick), text: '' }
          lines.push(current)
          if (lines.length > 5000) throw new Error('badMidi')
        }
        current.text += cleaned
      }
    }
  }
  // Only an unambiguous signature at the start describes the initial key.
  const signatures = tracks.flat().filter(event => event.type === 'keySignature' && event.tick === 0)
  const first = signatures[0]
  const keySignature = first && Number.isInteger(first.key) && first.key! >= -7 && first.key! <= 7 &&
    (first.scale === 0 || first.scale === 1) &&
    signatures.every(event => event.key === first.key && event.scale === first.scale)
    ? { key: first.key!, scale: first.scale } : undefined
  return { ...analyze(tracks.flat(), ppq), duration, initialBpm, lines: lines.filter(line => line.text.trim()), keySignature }
}
