import { expect, test, type Page } from '@playwright/test'
import { writeMidi, type MidiEvent } from 'midi-file'
import { parseSong } from '../src/midi/timeline'
import { linkBackup } from './backup-fixtures'

type StoredFile = { id: string; createdTime: string; data: Buffer; appProperties?: Record<string, string> }

// A private Drive in memory: resumable uploads, listing with appProperties, download and deletion by id.
async function mockDrive(page: Page, store: Map<string, StoredFile>) {
  const pending = new Map<string, Record<string, string> | undefined>()
  let next = 0
  await page.route('https://accounts.google.com/**', route => route.fulfill({ contentType: 'application/javascript',
    body: "window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:'mock',scope:o.scope,expires_in:3600})}),revoke:()=>{}}}}" }))
  await page.route('https://www.googleapis.com/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    expect(request.headers().authorization).toBe('Bearer mock')
    if (url.pathname === '/drive/v3/about') return route.fulfill({ json: { user: { emailAddress: 'music@example.test' } } })
    if (request.method() === 'POST') {
      const metadata = request.postDataJSON()
      expect(metadata.parents).toEqual(['appDataFolder'])
      const upload = 'u' + next++
      pending.set(upload, metadata.appProperties)
      return route.fulfill({ headers: { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=' + upload,
        'Access-Control-Expose-Headers': 'Location' } })
    }
    if (request.method() === 'PUT') {
      const upload = url.searchParams.get('upload_id')!
      const id = 'file' + next++
      store.set(id, { id, createdTime: new Date(Date.UTC(2026, 0, 1, 0, 0, next)).toISOString(), data: request.postDataBuffer()!,
        appProperties: pending.get(upload) })
      return route.fulfill({ json: { id } })
    }
    const id = url.pathname.split('/').pop()!
    if (request.method() === 'DELETE') {
      store.delete(id)
      return route.fulfill({ status: 204 })
    }
    if (url.searchParams.get('alt') === 'media') return route.fulfill({ body: store.get(id)!.data })
    expect(url.searchParams.get('spaces')).toBe('appDataFolder')
    return route.fulfill({ json: { files: [...store.values()].reverse().map(file => ({ id: file.id, createdTime: file.createdTime,
      size: String(file.data.length), ...(file.appProperties ? { appProperties: file.appProperties } : {}) })) } })
  })
}

function study(notes: number[], key: number, split = false) {
  const events: MidiEvent[] = [{ type: 'keySignature', meta: true, deltaTime: 0, key, scale: 0 }]
  for (const noteNumber of notes) {
    events.push({ type: 'noteOn', channel: 3, noteNumber, velocity: 100, deltaTime: 0 },
      { type: 'noteOff', channel: 3, noteNumber, velocity: 0, deltaTime: 480 })
  }
  const drums: MidiEvent[] = [
    { type: 'noteOn', channel: 9, noteNumber: 40, velocity: 100, deltaTime: 0 },
    { type: 'noteOff', channel: 9, noteNumber: 40, velocity: 0, deltaTime: 480 },
  ]
  return Buffer.from(writeMidi({ header: { format: split ? 1 : 0, numTracks: split ? 2 : 1, ticksPerBeat: 480 },
    tracks: split ? [events, drums] : [[...events, ...drums]] }))
}

test('recognizes relative minor cadences and preserves the declared signature', () => {
  for (const [key, tonic] of [[0, 57], [-4, 53]]) {
    for (const split of [true, false]) {
      const song = parseSong(study([0, 3, 7, 0, 5, 3, 7, 11, 0, 0].map(n => n + tonic), key, split))
      expect(song.keySignature).toEqual({ key, scale: 0 })
      expect(song.estimate).toEqual({ key, scale: 1 })
      expect(song.channels.map(part => part.channel)).toEqual([3, 9])
    }
  }
  expect(parseSong(study([60, 64, 67, 60, 65, 64, 67, 71, 60, 60], 0)).estimate).toEqual({ key: 0, scale: 0 })
  expect(parseSong(study([60, 60], 0)).estimate).toBeUndefined()
})

test('chart, combined filters, search and reader back retain context', async ({ page }) => {
  await page.goto('/')
  const file = (name: string, key: number) => ({ name, mimeType: 'audio/midi', buffer: study([57, 60, 64, 57], key) })
  await page.locator('#import-files').setInputFiles([file('A.B.mid', 0), file('A.C.kar', 2)])
  await expect(page.getByText(/2 brani importati/)).toBeVisible()
  await page.getByRole('button', { name: 'MID', exact: true }).press('Enter')
  await expect(page.locator('.score-link')).toHaveText('A.B')
  await page.getByRole('button', { name: 'MID', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByRole('button', { name: 'KAR', exact: true }).click()
  await page.getByRole('button', { name: 'MID', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByLabel('Cerca brani').fill('A.C')
  await page.locator('.score-link').click()
  await page.getByText('Strumenti', { exact: true }).click()
  await page.getByLabel(/Canale 4/).uncheck()
  await expect(page.getByLabel(/Canale 10/)).toBeChecked()
  await page.getByRole('button', { name: 'Indietro' }).click()
  await expect(page.getByLabel('Cerca brani')).toHaveValue('A.C')
  await expect(page.locator('.format-badge')).toHaveText('KAR')
  await expect(page.locator('[aria-pressed=true]')).toHaveCount(2)
})

test('two tablets exchange music via simulated private Drive and reject corrupt copies', async ({ browser, baseURL }) => {
  test.skip(process.env.GIRANOTA_DRIVE_TEST !== '1', 'Requires isolated build with dummy OAuth client')
  const store = new Map<string, StoredFile>()
  async function connect(page: Page) {
    await mockDrive(page, store)
    await page.goto(new URL('/backup', baseURL!).href)
    await expect(page.getByText('Collega Google Drive', { exact: true })).toHaveCount(0)
    await page.getByText('Scegli account Google').click()
    await expect(page.getByText('Sincronizza con Drive')).toBeVisible()
  }
  const first = await browser.newPage({ locale: 'it-IT' })
  const second = await browser.newPage({ locale: 'it-IT' })
  await first.goto(baseURL!)
  await first.getByText('Prova lo spartito demo').click()
  await expect(first.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await connect(first)
  await first.getByText('Salva una copia su Drive').click()
  await expect(first.getByText('Backup salvato su Google Drive.')).toBeVisible()
  await first.reload()
  await expect(first.getByText('music@example.test')).toBeVisible()
  await expect(first.getByText('Ripristina da Drive')).toBeEnabled()
  await first.getByText('Scollega Google Drive').click()
  await first.reload()
  await expect(first.getByText('Scegli account Google')).toBeEnabled()
  await expect(first.getByText('music@example.test')).toHaveCount(0)
  await connect(second)
  await second.getByText('Sincronizza con Drive').click()
  await expect(second.getByText('Sincronizzazione completata.')).toBeVisible()
  await second.getByText('Ripristina da Drive').click()
  await expect(second.getByRole('button', { name: 'Unisci' })).toBeVisible()
  await second.getByText('Annulla', { exact: true }).click()
  await second.getByRole('button', { name: /Indietro/ }).click()
  await second.getByRole('button', { name: 'Brani', exact: true }).click()
  await second.getByRole('button', { name: 'Modifica dettagli' }).click()
  await second.getByLabel('Tonalità di esecuzione').fill('Re')
  await second.getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(second.getByRole('article')).toContainText('Tonalità di esecuzione · Re')
  await second.getByRole('button', { name: 'Backup', exact: true }).click()
  await second.getByText('Sincronizza con Drive').click()
  await expect(second.getByRole('alert')).toContainText('Modifiche in conflitto')
  ;[...store.values()].at(-1)!.data.fill(0)
  await second.getByText('Ripristina da Drive').click()
  await expect(second.getByRole('alert')).toBeVisible()
  await second.getByRole('button', { name: /Indietro/ }).click()
  await expect(second.getByRole('article')).toContainText('Tonalità di esecuzione · Re')
  await first.close()
  await second.close()
})

test('Drive keeps a split backup together, restores every part and deletes it', async ({ page }) => {
  test.skip(process.env.GIRANOTA_DRIVE_TEST !== '1', 'Requires isolated build with dummy OAuth client')
  test.setTimeout(300_000)
  const store = new Map<string, StoredFile>()
  await mockDrive(page, store)
  await page.goto('/backup')
  await page.locator('#restore-backup').setInputFiles({ name: 'large.zip', mimeType: 'application/zip', buffer: linkBackup(5001) })
  await page.getByRole('button', { name: 'Unisci' }).click({ timeout: 90_000 })
  await expect(page.getByText(/Ripristino completato: 5001 brani aggiunti/)).toBeVisible({ timeout: 90_000 })
  await page.goto('/backup')
  await page.getByText('Scegli account Google').click()
  await page.getByText('Salva una copia su Drive').click()
  await expect(page.getByText('Backup salvato su Google Drive.')).toBeVisible({ timeout: 120_000 })
  const parts = [...store.values()]
  expect(parts.map(file => file.appProperties?.giranotaPart)).toEqual(['1', '2'])
  expect(new Set(parts.map(file => file.appProperties?.giranotaBackup)).size).toBe(1)
  // An interrupted upload leaves a lone part: it must not be offered.
  store.set('orphan', { id: 'orphan', createdTime: '2026-02-01T00:00:00.000Z', data: parts[0].data,
    appProperties: { giranotaBackup: 'broken', giranotaPart: '1', giranotaParts: '3' } })
  await page.reload()
  await expect(page.getByLabel('Ultimi backup').locator('option')).toHaveCount(1)
  await expect(page.getByLabel('Ultimi backup').locator('option')).toContainText('2 parti')
  await page.getByText('Ripristina da Drive').click()
  await expect(page.getByText('Parti selezionate: 2 di 2.')).toBeVisible({ timeout: 90_000 })
  await page.getByText('Annulla', { exact: true }).click()
  await page.getByRole('button', { name: 'Elimina backup' }).click()
  await expect(page.getByText(/verrà eliminato da Google Drive, con tutte le sue parti/)).toBeVisible()
  await page.getByRole('button', { name: 'Conferma eliminazione' }).click()
  await expect(page.getByText('Backup eliminato da Google Drive.')).toBeVisible()
  expect([...store.keys()]).toEqual(['orphan'])
  await expect(page.getByLabel('Ultimi backup')).toHaveCount(0)
})

test('Drive identifies disabled API and expired sessions without exposing Google errors', async ({ page }) => {
  test.skip(process.env.GIRANOTA_DRIVE_TEST !== '1', 'Requires a configured OAuth client')
  await page.route('https://accounts.google.com/**', route => route.fulfill({ contentType: 'application/javascript',
    body: "window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:'mock',scope:o.scope,expires_in:3600})})}}}" }))
  let attempts = 0
  await page.route('https://www.googleapis.com/**', route => {
    if (!attempts++) return route.fulfill({ status: 403, json: { error: { message: 'private details', details: [{ reason: 'SERVICE_DISABLED' }] } } })
    if (route.request().url().includes('/about')) return route.fulfill({ json: { user: { displayName: 'Tester' } } })
    return route.fulfill({ status: 401, json: { error: { message: 'private details' } } })
  })
  await page.goto('/backup')
  await expect(page.getByText('Collega Google Drive', { exact: true })).toHaveCount(0)
  const login = page.getByText('Scegli account Google', { exact: true })
  await login.click()
  await expect(page.getByRole('alert')).toContainText('Attiva Google Drive API')
  await login.click()
  await expect(page.getByRole('alert')).toContainText('Sessione scaduta')
  await expect(page.getByRole('alert')).not.toContainText('private details')
  await expect(login).toBeEnabled()
})
