import { pedalMark, pedalTimeline } from './mxlPedal'
import { Unzip, UnzipInflate, zipSync } from 'fflate'
import { writeMidi, type MidiEvent } from 'midi-file'
import type { OpenSheetMusicDisplay, MusicPartManagerIterator } from 'opensheetmusicdisplay'
import { parseSong } from './midi/timeline'
import type { MidiDocument } from './midi/open'

// parts holds the score's part names, indexed by MIDI channel.
export type MxlDocument = { xml: string; midi: MidiDocument; measures: number; parts: string[]; steps: { time: number; measure: number }[] }
const maxXml = 8 * 1024 * 1024
const invalid = () => new Error('badMxl')

function parseXml(text: string) {
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text)) throw invalid()
  const document = new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^<>]*>/gi, ''), 'application/xml')
  if (document.querySelector('parsererror')) throw invalid()
  return document
}

async function readArchive(blob: Blob) {
  if (!blob.size || blob.size > 10 * 1024 * 1024) throw invalid()
  const data = new Uint8Array(await blob.arrayBuffer())
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw invalid()
  const files = new Map<string, Uint8Array>()
  let total = 0
  let count = 0
  let failure = false
  const unzip = new Unzip(file => {
    if (++count > 64 || files.has(file.name) || file.name.length > 200 ||
      file.name.split('/').some(part => part === '..') || /^[\\/]|[:\\]/.test(file.name) ||
      (file.originalSize !== undefined && file.originalSize > maxXml)) throw invalid()
    files.set(file.name, new Uint8Array())
    const chunks: Uint8Array[] = []
    let length = 0
    file.ondata = (error, chunk, final) => {
      if (error || (total += chunk.length) > maxXml) { failure = true; throw invalid() }
      chunks.push(chunk)
      length += chunk.length
      if (final) {
        const bytes = new Uint8Array(length)
        let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
        files.set(file.name, bytes)
      }
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  // Small chunks bound the output before every decompressed-size check.
  for (let offset = 0; offset < data.length; offset += 1024) {
    unzip.push(data.subarray(offset, offset + 1024), offset + 1024 >= data.length)
    if (failure) throw invalid()
  }
  return files
}

// Normalize plain MusicXML at import so storage, backup and offline reopening use the same validated MXL path.
export async function packMusicXml(file: File) {
  if (!file.size || file.size > maxXml - 1024) throw invalid()
  const manifest = '<container><rootfiles><rootfile full-path="score.musicxml"/></rootfiles></container>'
  // A fixed timestamp keeps the library's content hash stable across imports.
  const bytes = zipSync({
    'META-INF/container.xml': new TextEncoder().encode(manifest),
    'score.musicxml': new Uint8Array(await file.arrayBuffer()),
  }, { level: 0, mtime: new Date(2000, 0, 1) })
  return new Blob([bytes], { type: 'application/vnd.recordare.musicxml' })
}

const ppq = 480
function sourceDirections(xml: Document, display: OpenSheetMusicDisplay) {
  const pedals = pedalTimeline()
  const tempos = new Map<number, number>()
  for (const part of Array.from(xml.querySelectorAll('score-partwise > part'))) {
    const channel = display.Sheet.Instruments.findIndex(instrument => instrument.IdString === part.getAttribute('id'))
    let divisions = 1
    Array.from(part.children).filter(node => node.tagName === 'measure').forEach((measure, number) => {
      let quarter = 0
      const start = display.Sheet.SourceMeasures[number]?.AbsoluteTimestamp.RealValue * 4
      if (!Number.isFinite(start)) throw invalid()
      for (const node of Array.from(measure.children)) {
        if (node.tagName === 'attributes' && node.querySelector('divisions')) {
          divisions = Number(node.querySelector('divisions')!.textContent)
          if (!Number.isFinite(divisions) || divisions <= 0) throw invalid()
        }
        const sound = node.tagName === 'sound' ? node : node.tagName === 'direction' ? node.querySelector('sound') : null
        if (node.tagName === 'direction' || node.tagName === 'sound') {
          const mark = pedalMark(node, channel, quarter, divisions, ppq)
          if (mark) pedals.add(number, mark)
        }
        if (sound?.hasAttribute('tempo')) {
          const bpm = Number(sound.getAttribute('tempo'))
          const offset = Number(node.querySelector('offset')?.textContent || 0) / divisions
          const tick = Math.round((start + quarter + offset) * ppq)
          if (!Number.isFinite(bpm) || bpm < 4 || bpm > 1000 || !Number.isFinite(tick) || tick < 0) throw invalid()
          if (tempos.has(tick) && Math.abs(tempos.get(tick)! - bpm) > 0.001) throw invalid()
          tempos.set(tick, bpm)
        }
        const length = Number(node.querySelector(':scope > duration')?.textContent || 0) / divisions
        if (node.tagName === 'backup') quarter -= length
        else if (node.tagName === 'forward' || (node.tagName === 'note' && !node.querySelector('chord'))) quarter += length
      }
    })
  }
  return { tempos: [...tempos].sort(([a], [b]) => a - b), pedals }
}

function sequence(display: OpenSheetMusicDisplay, iterator: MusicPartManagerIterator, xml: Document) {
  const events: { tick: number; event: MidiEvent }[] = []
  const steps: { tick: number; measure: number }[] = []
  let finalTick = 0
  let lastTempo = 0
  let positions = 0
  let notes = 0
  let previousSource = -1
  const { tempos, pedals } = sourceDirections(xml, display)
  function emitPedal(tick: number, channel: number, value: number) {
    events.push({ tick, event: { deltaTime: 0, type: 'controller', channel, controllerType: 64, value } })
  }
  for (const [channel, instrument] of display.Sheet.Instruments.entries()) {
    const program = Number(instrument.MidiInstrumentId)
    events.push({ tick: 0, event: { deltaTime: 0, type: 'programChange', channel,
      programNumber: Number.isInteger(program) && program >= 0 && program <= 127 ? program : 0 } })
  }
  while (!iterator.EndReached) {
    if (++positions > 30_000) throw invalid()
    const tick = Math.round(iterator.CurrentEnrolledTimestamp.RealValue * 4 * ppq)
    const source = Math.round(iterator.CurrentSourceTimestamp.RealValue * 4 * ppq)
    let bpm = iterator.CurrentBpm || iterator.CurrentMeasure.TempoInBPM || 120
    for (const [sourceTick, tempoBpm] of tempos) {
      if (sourceTick > source) break
      bpm = tempoBpm
      if (source >= previousSource && sourceTick > previousSource) {
        const value = Math.round(60_000_000 / tempoBpm)
        events.push({ tick: Math.max(0, tick - source + sourceTick), event: { deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: value } })
        lastTempo = value
      }
    }
    if (source < previousSource) lastTempo = 0
    previousSource = source
    if (!Number.isFinite(tick) || tick < 0 || !Number.isFinite(bpm) || bpm < 4 || bpm > 1000) throw invalid()
    const tempo = Math.round(60_000_000 / bpm)
    if (tempo !== lastTempo) {
      events.push({ tick, event: { deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: tempo } })
      lastTempo = tempo
    }
    steps.push({ tick, measure: iterator.CurrentMeasureIndex + 1 })
    events.push({ tick, event: { deltaTime: 0, meta: true, type: 'lyrics', text: '/' + (steps.length - 1) } })
    for (const voice of iterator.CurrentVoiceEntries) for (const note of voice.Notes) {
      if (note.isRest() || !note.Pitch || (note.NoteTie && note.NoteTie.StartNote !== note)) continue
      const pitch = Math.round(note.Pitch.getHalfTone() + 12 + (note.ParentStaff.ParentInstrument.PlaybackTranspose || 0))
      const length = Math.round((note.NoteTie?.Duration ?? note.Length).RealValue * 4 * ppq)
      const channel = Math.max(0, display.Sheet.Instruments.indexOf(note.ParentStaff.ParentInstrument))
      if (pitch < 0 || pitch > 127 || channel > 7 || !Number.isFinite(length) || length < 0 || ++notes > 20_000) throw invalid()
      if (!length) continue
      events.push({ tick, event: { deltaTime: 0, type: 'noteOn', channel, noteNumber: pitch, velocity: 80 } })
      events.push({ tick: tick + length, event: { deltaTime: 0, type: 'noteOff', channel, noteNumber: pitch, velocity: 0 } })
      finalTick = Math.max(finalTick, tick + length)
    }
    const start = iterator.CurrentEnrolledTimestamp.RealValue - iterator.CurrentRelativeInMeasureTimestamp.RealValue
    const measureEnd = Math.round((start + iterator.CurrentMeasure.Duration.RealValue) * 4 * ppq)
    pedals.play(iterator.CurrentMeasureIndex, Math.round(start * 4 * ppq), measureEnd, emitPedal)
    finalTick = Math.max(finalTick, measureEnd)
    iterator.moveToNext()
  }
  if (!steps.length) throw invalid()
  // SpessaSynth ends at the last channel message, even if rests precede endOfTrack.
  for (const channel of pedals.release(finalTick, emitPedal)) {
    events.push({ tick: finalTick, event: { deltaTime: 0, type: 'controller', channel, controllerType: 123, value: 0 } })
  }
  const order = (event: MidiEvent) => event.type === 'noteOff' ? -1 : event.type === 'noteOn' ? 1 : 0
  events.sort((a, b) => a.tick - b.tick || order(a.event) - order(b.event))
  let previous = 0
  const track = events.map(({ tick, event }) => { const result = { ...event, deltaTime: tick - previous }; previous = tick; return result })
  track.push({ deltaTime: Math.max(0, finalTick - previous), meta: true, type: 'endOfTrack' })
  const binary = new Uint8Array(writeMidi({ header: { format: 0, numTracks: 1, ticksPerBeat: ppq }, tracks: [track] })).buffer
  const song = parseSong(new Uint8Array(binary))
  return { midi: { ...song, lines: [], binary }, steps: song.lines.map((line, index) => ({ time: line.time, measure: steps[index].measure })) }
}

export async function openMxl(blob: Blob): Promise<MxlDocument> {
  try {
    const files = await readArchive(blob)
    const container = files.get('META-INF/container.xml')
    if (!container || container.length > 64 * 1024) throw invalid()
    const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const manifest = parseXml(decode(container))
    const root = Array.from(manifest.getElementsByTagNameNS('*', 'rootfile'))[0]?.getAttribute('full-path')
    if (!root || !files.get(root)?.length) throw invalid()
    const xml = parseXml(decode(files.get(root)!))
    if (xml.documentElement.tagName !== 'score-partwise' || xml.querySelectorAll('part').length > 8 ||
      !xml.querySelector('part > measure') || xml.querySelectorAll('part > measure').length > 1000 ||
      xml.querySelectorAll('note').length > 20_000 || xml.querySelectorAll('*').length > 200_000) throw invalid()
    for (const node of Array.from(xml.querySelectorAll('*'))) {
      if (['script', 'style', 'image', 'credit-image', 'svg', 'iframe', 'object', 'link', 'unpitched'].includes(node.localName.toLowerCase())) throw invalid()
      for (const attribute of Array.from(node.attributes)) {
        if (/^on/i.test(attribute.name) || /^(href|src|source)$/i.test(attribute.localName)) throw invalid()
      }
    }
    // Some exporters provide the sounding tie without the matching engraving element.
    // OSMD builds its sustained-note model from the engraving element.
    for (const note of Array.from(xml.querySelectorAll('note'))) {
      for (const tie of Array.from(note.children).filter(node => node.tagName === 'tie')) {
        const type = tie.getAttribute('type')
        if (type !== 'start' && type !== 'stop') throw invalid()
        let notations = note.querySelector(':scope > notations')
        if (!notations) { notations = xml.createElement('notations'); note.append(notations) }
        if (!notations.querySelector(`tied[type="${type}"]`)) {
          const tied = xml.createElement('tied')
          tied.setAttribute('type', type)
          notations.append(tied)
        }
      }
    }
    const text = new XMLSerializer().serializeToString(xml)
    const { OpenSheetMusicDisplay, MusicPartManagerIterator } = await import('opensheetmusicdisplay')
    const display = new OpenSheetMusicDisplay(document.createElement('div'), { autoResize: false, backend: 'svg' })
    try {
      await display.load(xml)
      const result = sequence(display, new MusicPartManagerIterator(display.Sheet), xml)
      const fifths = Number(xml.querySelector('part > measure attributes key fifths')?.textContent)
      const mode = xml.querySelector('part > measure attributes key mode')?.textContent
      if (xml.querySelector('key fifths') && Number.isInteger(fifths) && fifths >= -7 && fifths <= 7 && (!mode || mode === 'major' || mode === 'minor')) {
        result.midi.armature = fifths
        if (mode) result.midi.keySignature = { key: fifths, scale: mode === 'minor' ? 1 : 0 }
      }
      const parts = display.Sheet.Instruments.map(instrument =>
        String(instrument.Name ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60))
      return { xml: text, ...result, parts, measures: display.Sheet.SourceMeasures.length }
    } finally { display.clear() }
  } catch { throw invalid() }
}
