import { midiWorker, openMidi } from './midi/open'
import { linkPrefix, linkMime } from './links'
import { Zip, ZipPassThrough } from 'fflate'
import { listScores, listSetlists, openDocument, readScore, sourceFormat, validBpm, validMuted, type LibraryScore, type Setlist, type StoredScore } from './score'
import { parsePageTiming, type PageTiming } from './timing'
import { language } from './messages'

declare const __APP_VERSION__: string

export const backupVersion = 3
const backupFormat = 'giranota-backup'
const manifestName = 'giranota-backup.json'
const megabyte = 1024 * 1024
// Export and restore share these limits, so every exported backup can be restored.
const limits = {
  scores: 20_000,
  setlists: 1000,
  setlistEntries: 300,
  manifest: 12 * megabyte,
  centralDirectory: 4 * megabyte,
  pdf: 50 * megabyte,
  midi: 2 * megabyte,
  mxl: 10 * megabyte,
  link: 2048,
}
const identifier = /^[A-Za-z0-9_-]{1,128}$/
const digest = /^[0-9a-f]{64}$/

type ScoreType = 'pdf' | 'midi' | 'link' | 'mxl'
type ManifestScore = {
  id: string
  type: ScoreType
  name: string
  performanceKey: string
  notes: string
  file: string
  size: number
  sha256: string
  bpm?: number
  muted?: number[]
  pageTiming?: PageTiming
}
// Parts of one backup share an id; each part is a complete backup of its own songs.
export type BackupPart = { id: string; index: number; total: number }
type Manifest = { scores: ManifestScore[]; setlists: Setlist[]; part?: BackupPart }
type Entry = { offset: number; size: number; stored: boolean }

export type RestorePlan = { scores: StoredScore[]; setlists: Setlist[]; bytes: number; part?: BackupPart }
export type CombinedPlan = RestorePlan & { complete: boolean; parts?: { present: number; total: number } }
const partLimits = { scores: 5000, bytes: 400 * megabyte }
export type Progress = (done: number, total: number) => void

export class BackupError extends Error {
  constructor(public readonly reason: 'backupInvalid' | 'backupFuture' | 'backupItem' | 'backupInterrupted' | 'backupRead' | 'backupTooLarge' | 'backupParts',
    readonly values: Record<string, string | number> = {}) {
    super(reason)
  }
}

const invalid = () => new BackupError('backupInvalid')

function checkBackupSize(scores: number) {
  if (scores <= limits.scores) return
  const format = (value: number) => value.toLocaleString(language === 'it' ? 'it-IT' : 'en-GB')
  throw new BackupError('backupTooLarge', { count: format(scores), max: format(limits.scores) })
}

function aborted(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Backup cancelled', 'AbortError')
}

async function sha256(data: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

function typeOf(data: Uint8Array): ScoreType {
  if (new TextDecoder().decode(data.subarray(0, 8)) === linkPrefix) return 'link'
  if (data[0] === 0x50 && data[1] === 0x4b && data[2] === 3 && data[3] === 4) return 'mxl'
  return data[0] === 0x4d && data[1] === 0x54 && data[2] === 0x68 && data[3] === 0x64 ? 'midi' : 'pdf'
}

type Source = { item: LibraryScore; stored: StoredScore }

// Part 1 holds every setlist with all its songs, so each setlist stays complete and ordered.
function planParts(sources: Source[], setlists: Setlist[]) {
  const listed = new Set(setlists.flatMap(list => list.scoreIds))
  const parts: Source[][] = [sources.filter(source => listed.has(source.item.id))]
  let bytes = parts[0].reduce((total, source) => total + source.stored.blob.size, 0)
  for (const source of sources.filter(source => !listed.has(source.item.id))) {
    const size = source.stored.blob.size
    if (parts[parts.length - 1].length && (parts[parts.length - 1].length >= partLimits.scores || bytes + size > partLimits.bytes)) {
      parts.push([])
      bytes = 0
    }
    parts[parts.length - 1].push(source)
    bytes += size
  }
  return parts
}

export async function exportBackup(onProgress: Progress, signal: AbortSignal) {
  const [items, setlists] = await Promise.all([listScores(), listSetlists()])
  const sources: Source[] = []
  for (const item of items) {
    aborted(signal)
    const stored = await readScore(item.id)
    if (stored) sources.push({ item, stored })
  }
  const parts = planParts(sources, setlists)
  checkBackupSize(parts[0].length)
  const id = parts.length > 1 ? crypto.randomUUID() : undefined
  const blobs: Blob[] = []
  let done = 0
  for (const [index, part] of parts.entries()) {
    blobs.push(await zipPart(part, index === 0 ? setlists : [], id ? { id, index: index + 1, total: parts.length } : undefined,
      () => onProgress(++done, sources.length), signal))
  }
  return blobs
}

async function zipPart(sources: Source[], setlists: Setlist[], part: BackupPart | undefined, onItem: () => void, signal: AbortSignal) {
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let zip!: Zip
  const finished = new Promise<Blob>((resolve, reject) => {
    zip = new Zip((error, data, final) => {
      if (error) {
        reject(error)
        return
      }
      chunks.push(data as Uint8Array<ArrayBuffer>)
      if (final) resolve(new Blob(chunks, { type: 'application/zip' }))
    })
  })
  const scores: ManifestScore[] = []

  try {
    for (const [index, { item, stored }] of sources.entries()) {
      aborted(signal)
      const buffer = await stored.blob.arrayBuffer()
      const data = new Uint8Array(buffer)
      const type = typeOf(data)
      const file = `files/${String(index + 1).padStart(4, '0')}.${type === 'midi' ? item.format === 'kar' ? 'kar' : 'mid' : type === 'link' ? 'giranota-link' : type === 'mxl' ? 'mxl' : 'pdf'}`
      scores.push({
        id: item.id, type, name: item.name, performanceKey: item.performanceKey, notes: item.notes,
        file, size: data.byteLength, sha256: await sha256(buffer),
        ...(stored.bpm !== undefined ? { bpm: stored.bpm } : {}),
        ...((type === 'midi' || type === 'mxl') && stored.muted?.length ? { muted: stored.muted } : {}),
        ...(type === 'pdf' && stored.pageTiming ? { pageTiming: parsePageTiming(stored.pageTiming) } : {}),
      })
      const entry = new ZipPassThrough(file)
      zip.add(entry)
      entry.push(data, true)
      onItem()
    }
    aborted(signal)
    const ids = new Set(scores.map(score => score.id))
    const manifest = {
      format: backupFormat,
      version: backupVersion,
      app: __APP_VERSION__,
      createdAt: new Date().toISOString(),
      scores,
      setlists: setlists.map(list => ({ id: list.id, name: list.name, scoreIds: list.scoreIds.filter(id => ids.has(id)) })),
      ...(part ? { part } : {}),
    }
    const entry = new ZipPassThrough(manifestName)
    zip.add(entry)
    entry.push(new TextEncoder().encode(JSON.stringify(manifest)), true)
    zip.end()
  } catch (error) {
    zip.terminate()
    throw error
  }
  return finished
}

async function read(blob: Blob, start: number, end: number) {
  if (start < 0 || end > blob.size || start > end) throw invalid()
  return new DataView(await blob.slice(start, end).arrayBuffer())
}

async function readEntries(file: Blob) {
  const tailStart = Math.max(0, file.size - 22 - 65535)
  const tail = await read(file, tailStart, file.size)
  let end = -1
  for (let position = tail.byteLength - 22; position >= 0; position -= 1) {
    if (tail.getUint32(position, true) === 0x06054b50) {
      end = position
      break
    }
  }
  if (end < 0) throw invalid()

  const count = tail.getUint16(end + 10, true)
  const size = tail.getUint32(end + 12, true)
  const offset = tail.getUint32(end + 16, true)
  if (tail.getUint16(end + 4, true) !== 0 || tail.getUint16(end + 6, true) !== 0 ||
    tail.getUint16(end + 8, true) !== count || count > limits.scores + 1 ||
    size > limits.centralDirectory || offset + size > tailStart + end) throw invalid()

  const directory = await read(file, offset, offset + size)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const entries = new Map<string, Entry>()
  let position = 0
  for (let index = 0; index < count; index += 1) {
    if (position + 46 > directory.byteLength || directory.getUint32(position, true) !== 0x02014b50) throw invalid()
    const flags = directory.getUint16(position + 8, true)
    const method = directory.getUint16(position + 10, true)
    const compressed = directory.getUint32(position + 20, true)
    const uncompressed = directory.getUint32(position + 24, true)
    const nameLength = directory.getUint16(position + 28, true)
    const next = position + 46 + nameLength + directory.getUint16(position + 30, true) + directory.getUint16(position + 32, true)
    if (next > directory.byteLength || (flags & 1) !== 0) throw invalid()
    let name: string
    try {
      name = decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + position + 46, nameLength))
    } catch {
      throw invalid()
    }
    if (entries.has(name)) throw invalid()
    entries.set(name, {
      offset: directory.getUint32(position + 42, true),
      size: uncompressed,
      stored: method === 0 && compressed === uncompressed,
    })
    position = next
  }
  return { entries, dataEnd: offset }
}

async function entryData(file: Blob, entry: Entry, dataEnd: number, type: string) {
  if (!entry.stored) throw invalid()
  const header = await read(file, entry.offset, entry.offset + 30)
  if (header.getUint32(0, true) !== 0x04034b50) throw invalid()
  const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true)
  if (start + entry.size > dataEnd) throw invalid()
  return file.slice(start, start + entry.size, type)
}

function text(value: unknown, min: number, max: number) {
  if (typeof value !== 'string') throw invalid()
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) throw invalid()
  return trimmed
}

function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}

function list(value: unknown, max: number) {
  if (!Array.isArray(value) || value.length > max) throw invalid()
  return value as unknown[]
}

function validateManifest(value: unknown): Manifest {
  const manifest = record(value)
  if (manifest.format !== backupFormat || !Number.isInteger(manifest.version) || (manifest.version as number) < 1) throw invalid()
  if ((manifest.version as number) > backupVersion) throw new BackupError('backupFuture')

  const ids = new Set<string>()
  const files = new Set<string>()
  const scores = list(manifest.scores, limits.scores).map(item => {
    const score = record(item)
    const id = score.id
    const type = score.type
    const file = score.file
    const size = score.size
    const hash = score.sha256
    if (typeof id !== 'string' || !identifier.test(id) || ids.has(id)) throw invalid()
    if (type !== 'pdf' && type !== 'midi' && type !== 'link' && type !== 'mxl') throw invalid()
    if (type === 'mxl' && (manifest.version as number) < 3) throw invalid()
    if (typeof file !== 'string' || file.length > 200 || file === manifestName || files.has(file)) throw invalid()
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > limits[type]) throw invalid()
    if (typeof hash !== 'string' || !digest.test(hash)) throw invalid()
    ids.add(id)
    files.add(file)
    const bpm = score.bpm
    if (bpm !== undefined && ((type !== 'midi' && type !== 'mxl') || typeof bpm !== 'number' || !Number.isSafeInteger(bpm))) throw invalid()
    const muted = score.muted
    if (muted !== undefined && ((type !== 'midi' && type !== 'mxl') || !validMuted(muted) || !muted.length)) throw invalid()
    let pageTiming: PageTiming | undefined
    if (score.pageTiming !== undefined) {
      if (type !== 'pdf') throw invalid()
      try { pageTiming = parsePageTiming(score.pageTiming) } catch { throw invalid() }
    }
    return {
      id, type, file, size, sha256: hash,
      name: text(score.name, 1, 200),
      performanceKey: text(score.performanceKey, 0, 40),
      notes: text(score.notes, 0, 4000),
      ...(bpm !== undefined ? { bpm } : {}),
      ...(muted !== undefined ? { muted } : {}),
      ...(pageTiming ? { pageTiming } : {}),
    } satisfies ManifestScore
  })

  const listIds = new Set<string>()
  const setlists = list(manifest.setlists, limits.setlists).map(item => {
    const setlist = record(item)
    const id = setlist.id
    if (typeof id !== 'string' || !identifier.test(id) || listIds.has(id)) throw invalid()
    listIds.add(id)
    const scoreIds = list(setlist.scoreIds, limits.setlistEntries).map(scoreId => {
      if (typeof scoreId !== 'string' || !ids.has(scoreId)) throw invalid()
      return scoreId
    })
    return { id, name: text(setlist.name, 1, 120), scoreIds }
  })
  let part: BackupPart | undefined
  if (manifest.part !== undefined) {
    const { id, index, total } = record(manifest.part)
    if (typeof id !== 'string' || !identifier.test(id) || typeof total !== 'number' || !Number.isInteger(total) || total < 2 ||
      total > 1000 || typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > total) throw invalid()
    part = { id, index, total }
  }
  return { scores, setlists, part }
}

// Several files must be distinct parts of the same backup; Replace needs every part.
export function combinePlans(plans: RestorePlan[]): CombinedPlan {
  const group = plans[0]?.part
  if (plans.length === 1 && !group) return { ...plans[0], complete: true }
  if (!group || plans.some(plan => plan.part?.id !== group.id || plan.part.total !== group.total)) throw new BackupError('backupParts')
  const indexes = new Set(plans.map(plan => plan.part!.index))
  if (indexes.size !== plans.length) throw new BackupError('backupParts')
  const scoreIds = new Set<string>()
  const listIds = new Set<string>()
  return {
    scores: plans.flatMap(plan => plan.scores).filter(score => !scoreIds.has(score.id) && !!scoreIds.add(score.id)),
    setlists: plans.flatMap(plan => plan.setlists).filter(list => !listIds.has(list.id) && !!listIds.add(list.id)),
    bytes: plans.reduce((total, plan) => total + plan.bytes, 0),
    complete: indexes.size === group.total,
    parts: { present: indexes.size, total: group.total },
  }
}

export async function prepareRestore(file: Blob, onProgress: Progress, signal: AbortSignal): Promise<RestorePlan> {
  if (file.size < 22) throw invalid()
  const { entries, dataEnd } = await readEntries(file)
  const manifestEntry = entries.get(manifestName)
  if (!manifestEntry || manifestEntry.size > limits.manifest) throw invalid()
  let parsed: unknown
  try {
    parsed = JSON.parse(await (await entryData(file, manifestEntry, dataEnd, 'application/json')).text())
  } catch (error) {
    throw error instanceof BackupError ? error : invalid()
  }
  const manifest = validateManifest(parsed)

  const scores: StoredScore[] = []
  let bytes = 0
  let worker: Worker | undefined
  try {
    for (const [index, score] of manifest.scores.entries()) {
      aborted(signal)
      const entry = entries.get(score.file)
      if (!entry || entry.size !== score.size) throw invalid()
      const blob = await entryData(file, entry, dataEnd, score.type === 'midi' ? 'audio/midi' : score.type === 'link' ? linkMime : score.type === 'mxl' ? 'application/vnd.recordare.musicxml' : 'application/pdf')
      const buffer = await blob.arrayBuffer()
      if (await sha256(buffer) !== score.sha256 || typeOf(new Uint8Array(buffer)) !== score.type) throw invalid()
      try {
        const input = new Blob([buffer])
        if (score.type === 'midi') {
          worker ??= midiWorker()
          const song = await openMidi(input, worker)
          if (score.bpm !== undefined && !validBpm(score.bpm, song.initialBpm)) throw invalid()
          if (score.muted && !validMuted(score.muted, song.channels.map(({ channel }) => channel))) throw invalid()
        } else {
          const document = await openDocument({ blob: input, name: 'backup.pdf' })
          try {
            if (score.bpm !== undefined && (document.kind !== 'mxl' || !validBpm(score.bpm, document.mxl.midi.initialBpm))) throw invalid()
            if (score.muted && (document.kind !== 'mxl' ||
              !validMuted(score.muted, document.mxl.midi.channels.map(({ channel }) => channel)))) throw invalid()
            if (score.pageTiming && document.kind === 'pdf') parsePageTiming(score.pageTiming, document.pdf.numPages)
          } finally {
            await document.dispose().catch(() => undefined)
          }
        }
      } catch (error) {
        const interrupted = error instanceof Error && error.message === 'midiInterrupted'
        throw new BackupError(interrupted ? 'backupInterrupted' : 'backupItem', { index: index + 1, name: score.name })
      }
      const format = await sourceFormat({ blob, name: score.file })
      scores.push({ id: score.id, name: score.name, performanceKey: score.performanceKey, notes: score.notes, blob, format,
        ...(score.bpm !== undefined ? { bpm: score.bpm } : {}),
        ...(score.muted ? { muted: score.muted } : {}),
        ...(score.pageTiming ? { pageTiming: score.pageTiming } : {}) })
      bytes += score.size
      onProgress(index + 1, manifest.scores.length)
    }
  } finally {
    worker?.terminate()
  }
  return { scores, setlists: manifest.setlists, bytes, ...(manifest.part ? { part: manifest.part } : {}) }
}

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch {
    // Persistence is best effort and must not block the library.
  }
}

export async function storageStatus() {
  try {
    const [persisted, estimate] = await Promise.all([
      navigator.storage?.persisted ? navigator.storage.persisted() : Promise.resolve(undefined),
      navigator.storage?.estimate ? navigator.storage.estimate() : Promise.resolve(undefined),
    ])
    return { persisted, usage: estimate?.usage, quota: estimate?.quota }
  } catch {
    return { persisted: undefined, usage: undefined, quota: undefined }
  }
}
