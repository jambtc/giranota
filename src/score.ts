import { linkPrefix, readMusicLink } from './links'
import { openMidi } from './midi/open'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { parsePageTiming, type PageTiming } from './timing'

export type ScoreSource = { name: string; blob: Blob }

export class ScoreError extends Error {
  constructor(public readonly reason: 'badFile' | 'pageLimit' | 'pdfUnviewable') {
    super(reason)
  }
}

async function validatePdfContent(pdf: PDFDocumentProxy) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new ScoreError('pdfUnviewable')
  try {
    // A small preview forces image decoding before the original is saved.
    // Blank cover pages remain valid when another page has visible content.
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      try {
        const natural = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(256 / natural.width, 256 / natural.height) })
        canvas.width = Math.max(1, Math.ceil(viewport.width))
        canvas.height = Math.max(1, Math.ceil(viewport.height))
        await page.render({ canvas, viewport, background: '#ffffff' }).promise
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index + 3] && (pixels[index] < 254 || pixels[index + 1] < 254 || pixels[index + 2] < 254)) return
        }
      } finally {
        page.cleanup()
      }
    }
    throw new ScoreError('pdfUnviewable')
  } catch {
    throw new ScoreError('pdfUnviewable')
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function openScore({ blob }: ScoreSource) {
  if (blob.size === 0 || blob.size > 50 * 1024 * 1024) throw new ScoreError('badFile')

  const data = new Uint8Array(await blob.arrayBuffer())
  const header = new TextDecoder().decode(data.subarray(0, 1024))
  if (!header.includes('%PDF-')) throw new ScoreError('badFile')

  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  GlobalWorkerOptions.workerSrc = workerUrl
  const task = getDocument({
    data,
    enableXfa: false,
    maxImageSize: 40_000_000,
    canvasMaxAreaInBytes: 16_000_000,
    stopAtErrors: true,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
  })

  try {
    const pdf = await task.promise
    if (pdf.numPages > 300) throw new ScoreError('pageLimit')
    await validatePdfContent(pdf)
    return { pdf, dispose: () => task.destroy() }
  } catch (error) {
    await task.destroy().catch(() => undefined)
    throw error
  }
}


export async function openDocument(source: ScoreSource) {
  const prefix = new TextDecoder().decode(await source.blob.slice(0, 8).arrayBuffer())
  if (prefix === linkPrefix) {
    return { kind: 'link' as const, link: await readMusicLink(source.blob), dispose: async () => {} }
  }
  const header = prefix.slice(0, 4)
  if (header === 'MThd') {
    return { kind: 'midi' as const, midi: await openMidi(source.blob), dispose: async () => {} }
  }
  if (header === 'PK\x03\x04' || /\.mxl$/i.test(source.name)) {
    const { openMxl } = await import('./mxl')
    return { kind: 'mxl' as const, mxl: await openMxl(source.blob), dispose: async () => {} }
  }
  if (/\.(mid|midi|kar)$/i.test(source.name)) throw new Error('badMidi')
  return { kind: 'pdf' as const, ...await openScore(source) }
}


export type MusicFormat = 'pdf' | 'mid' | 'kar' | 'mxl' | 'youtube' | 'spotify' | 'other'
export type LibraryScore = { id: string; name: string; performanceKey: string; notes: string; online?: boolean; format?: MusicFormat }
export type StoredScore = LibraryScore & { blob: Blob; bpm?: number; muted?: number[]; pageTiming?: PageTiming }

export async function sourceFormat(source: ScoreSource): Promise<MusicFormat> {
  const header = new TextDecoder().decode(await source.blob.slice(0, 1024).arrayBuffer())
  if (header.startsWith(linkPrefix)) return (await readMusicLink(source.blob)).provider
  if (header.startsWith('MThd')) return /\.kar$/i.test(source.name) ? 'kar' : 'mid'
  if (header.startsWith('PK\x03\x04')) return 'mxl'
  return header.includes('%PDF-') ? 'pdf' : 'other'
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('giranota', 3)
    request.onupgradeneeded = event => {
      const database = request.result
      const scores = event.oldVersion === 0
        ? database.createObjectStore('scores')
        : request.transaction!.objectStore('scores')
      const settings = event.oldVersion < 2 ? database.createObjectStore('settings') : request.transaction!.objectStore('settings')
      database.createObjectStore('setlists')
      if (event.oldVersion === 1) {
        const previous = scores.get('last')
        previous.onsuccess = () => {
          if (!previous.result) return
          scores.put({ ...previous.result, id: 'legacy', performanceKey: '', notes: '' }, 'legacy')
          scores.delete('last')
          settings.put('legacy', 'last')
        }
      }
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(
  mode: IDBTransactionMode,
  action: (transaction: IDBTransaction, complete: (value: T) => void) => void,
) {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const operation = database.transaction(['scores', 'settings', 'setlists'], mode)
      let value: T
      operation.oncomplete = () => resolve(value)
      operation.onabort = () => reject(operation.error)
      action(operation, result => { value = result })
    })
  } finally {
    database.close()
  }
}

export function readScore(id?: string) {
  return transaction<StoredScore | undefined>('readonly', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const get = (key: string) => {
      const request = scores.get(key)
      request.onsuccess = () => complete(request.result)
    }
    if (id) {
      get(id)
    } else {
      const last = operation.objectStore('settings').get('last')
      last.onsuccess = () => { if (last.result) get(last.result) }
    }
  })
}

export async function listScores() {
  const records = await transaction<StoredScore[]>('readonly', (operation, complete) => {
    const request = operation.objectStore('scores').getAll()
    request.onsuccess = () => complete(request.result)
  })
  const items = await Promise.all(records.map(async record => {
    const format = record.format || await sourceFormat(record)
    const { id, name, performanceKey, notes } = record
    return { id, name, performanceKey, notes, format, online: format === 'youtube' || format === 'spotify' }
  }))
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

// Older libraries identify the bundled sample by its original SHA-256 and localized title.
const samples = new Map([
  ['8aa9f3d26f7016fdac609147e6cdacf3e2b9fd9e889b339679215d85082c739d', ['Morning study', 'Studio del mattino']],
  ['2c374472c17b777ee6341303797c1953a694d80ccc2a20ec1b27f46c27ecbc5c', ['Marea di vetro']],
])

export function isSample(item: LibraryScore) {
  return samples.get(item.id)?.includes(item.name) === true
}

export async function libraryAfterImport() {
  const [items, lists] = await Promise.all([listScores(), listSetlists()])
  if (!items.some(item => !isSample(item))) return { items, lists }
  const removed = new Set<string>()
  for (const sample of items.filter(isSample)) {
    if (sample.performanceKey || sample.notes || lists.some(list => list.scoreIds.includes(sample.id))) continue
    const stored = await readScore(sample.id)
    if (!stored || stored.pageTiming || stored.bpm || stored.muted?.length || stored.blob.size > 1024 * 1024) continue
    const digest = await crypto.subtle.digest('SHA-256', await stored.blob.arrayBuffer())
    if (Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') !== sample.id) continue
    await deleteScore(sample.id)
    removed.add(sample.id)
  }
  return { items: removed.size ? items.filter(item => !removed.has(item.id)) : items, lists }
}

export async function saveScore(source: ScoreSource & Partial<LibraryScore>, remember = true) {
  const format = await sourceFormat(source)
  const digest = await crypto.subtle.digest('SHA-256', await source.blob.arrayBuffer())
  const id = source.id || Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return transaction<StoredScore>('readwrite', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const existing = scores.get(id)
    existing.onsuccess = () => {
      const record: StoredScore = existing.result ? { ...existing.result, format: existing.result.format || format } : {
        ...source, name: source.name.slice(0, 200), id, format,
        performanceKey: (source.performanceKey || '').slice(0, 40), notes: (source.notes || '').slice(0, 4000),
      }
      scores.put(record, id)
      if (!isSample(record)) operation.objectStore('settings').put('yes', 'hasImported')
      if (remember) operation.objectStore('settings').put(id, 'last')
      complete(record)
    }
  })
}

export async function updateScore(id: string, name: string, performanceKey: string, notes: string) {
  const title = name.trim()
  const key = performanceKey.trim()
  if (!title || title.length > 200 || key.length > 40 || notes.length > 4000) return Promise.reject(new Error('Invalid metadata'))
  const previous = await readScore(id)
  if (!previous) throw new Error('Score unavailable')
  const format = previous.format || await sourceFormat(previous)
  return transaction<void>('readwrite', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const request = scores.get(id)
    request.onsuccess = () => {
      if (!request.result) { operation.abort(); return }
      scores.put({ ...request.result, name: title, performanceKey: key, notes: notes.trim(), format }, id)
      complete(undefined)
    }
  })
}

export function validBpm(value: unknown, original: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= original / 2 && value <= original * 2
}

export function updateBpm(id: string, value: number, original: number) {
  if (!validBpm(value, original)) return Promise.reject(new Error('Invalid tempo'))
  return transaction<void>('readwrite', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const request = scores.get(id)
    request.onsuccess = () => {
      const record: StoredScore | undefined = request.result
      if (!record) { operation.abort(); return }
      if (value === original) delete record.bpm
      else record.bpm = value
      scores.put(record, id)
      complete(undefined)
    }
  })
}

// Silenced channels are sorted, distinct MIDI channel numbers.
export function validMuted(value: unknown, channels?: number[]): value is number[] {
  return Array.isArray(value) && value.length <= 16 &&
    value.every((channel, index) => Number.isInteger(channel) && channel >= 0 && channel <= 15 &&
      (index === 0 || channel > value[index - 1]) && (!channels || channels.includes(channel)))
}

export function updateMuted(id: string, value: number[]) {
  const muted = [...value].sort((a, b) => a - b)
  if (!validMuted(muted)) return Promise.reject(new Error('Invalid channels'))
  return transaction<void>('readwrite', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const request = scores.get(id)
    request.onsuccess = () => {
      const record: StoredScore | undefined = request.result
      if (!record) { operation.abort(); return }
      if (muted.length) record.muted = muted
      else delete record.muted
      scores.put(record, id)
      complete(undefined)
    }
  })
}

export async function updatePageTiming(id: string, value: PageTiming, pageCount: number) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 300) throw new Error('Invalid page count')
  const pageTiming = parsePageTiming(value, pageCount)
  const previous = await readScore(id)
  if (!previous || await sourceFormat(previous) !== 'pdf') throw new Error('Score unavailable')
  return transaction<void>('readwrite', (operation, complete) => {
    const scores = operation.objectStore('scores')
    const request = scores.get(id)
    request.onsuccess = () => {
      if (!request.result) { operation.abort(); return }
      scores.put({ ...request.result, pageTiming }, id)
      complete(undefined)
    }
  })
}

export function deleteScore(id: string) {
  return transaction<void>('readwrite', (operation, complete) => {
    operation.objectStore('scores').delete(id)
    const setlists = operation.objectStore('setlists')
    const lists = setlists.getAll()
    lists.onsuccess = () => {
      for (const list of lists.result as Setlist[]) {
        if (list.scoreIds.includes(id)) {
          setlists.put({ ...list, scoreIds: list.scoreIds.filter(scoreId => scoreId !== id) }, list.id)
        }
      }
    }
    const settings = operation.objectStore('settings')
    const last = settings.get('last')
    last.onsuccess = () => { if (last.result === id) settings.delete('last') }
    complete(undefined)
  })
}

export type Setlist = { id: string; name: string; scoreIds: string[] }

export function listSetlists() {
  return transaction<Setlist[]>('readonly', (operation, complete) => {
    const request = operation.objectStore('setlists').getAll()
    request.onsuccess = () => complete(
      (request.result as Setlist[]).sort((a, b) => a.name.localeCompare(b.name)),
    )
  })
}

export function saveSetlist(list: Setlist) {
  const name = list.name.trim()
  if (!name || name.length > 120 || list.scoreIds.length > 300) {
    return Promise.reject(new Error('Invalid setlist'))
  }
  return transaction<void>('readwrite', (operation, complete) => {
    const keys = operation.objectStore('scores').getAllKeys()
    keys.onsuccess = () => {
      const existing = new Set(keys.result)
      if (list.scoreIds.some(id => !existing.has(id))) {
        operation.abort()
        return
      }
      operation.objectStore('setlists').put({ ...list, name }, list.id)
      complete(undefined)
    }
  })
}

export function deleteSetlist(id: string) {
  return transaction<void>('readwrite', (operation, complete) => {
    operation.objectStore('setlists').delete(id)
    complete(undefined)
  })
}

export function libraryStats() {
  return transaction<{ scores: number; bytes: number }>('readonly', (operation, complete) => {
    const request = operation.objectStore('scores').getAll()
    request.onsuccess = () => {
      const scores = request.result as StoredScore[]
      complete({ scores: scores.length, bytes: scores.reduce((total, score) => total + score.blob.size, 0) })
    }
  })
}

export function readSetting(key: string) {
  return transaction<unknown>('readonly', (operation, complete) => {
    const request = operation.objectStore('settings').get(key)
    request.onsuccess = () => complete(request.result)
  })
}

export function writeSetting(key: string, value: string) {
  return transaction<void>('readwrite', (operation, complete) => {
    operation.objectStore('settings').put(value, key)
    complete(undefined)
  })
}

export type RestoreResult = { addedScores: number; keptScores: number; addedSetlists: number; keptSetlists: number }

export function restoreLibrary(scores: StoredScore[], lists: Setlist[], mode: 'merge' | 'replace') {
  return transaction<RestoreResult>('readwrite', (operation, complete) => {
    const scoreStore = operation.objectStore('scores')
    const listStore = operation.objectStore('setlists')
    const result: RestoreResult = { addedScores: 0, keptScores: 0, addedSetlists: 0, keptSetlists: 0 }

    function write(existingScores: Set<IDBValidKey>, existingLists: Set<IDBValidKey>) {
      if (scores.length || lists.length) operation.objectStore('settings').put('yes', 'hasImported')
      for (const score of scores) {
        if (existingScores.has(score.id)) {
          result.keptScores += 1
        } else {
          scoreStore.put(score, score.id)
          result.addedScores += 1
        }
      }
      for (const list of lists) {
        if (existingLists.has(list.id)) {
          result.keptSetlists += 1
        } else {
          listStore.put(list, list.id)
          result.addedSetlists += 1
        }
      }
      complete(result)
    }

    if (mode === 'replace') {
      scoreStore.clear()
      listStore.clear()
      operation.objectStore('settings').delete('last')
      write(new Set(), new Set())
      return
    }
    const scoreKeys = scoreStore.getAllKeys()
    scoreKeys.onsuccess = () => {
      const listKeys = listStore.getAllKeys()
      listKeys.onsuccess = () => write(new Set(scoreKeys.result), new Set(listKeys.result))
    }
  })
}
