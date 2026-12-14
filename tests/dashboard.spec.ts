import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { writeMidi } from 'midi-file'
import { unzipSync } from 'fflate'

const pdf = readFileSync(new URL('../public/demo/morning-study.pdf', import.meta.url))
const midi = (key: number, scale: number) => Buffer.from(writeMidi({
  header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
  tracks: [[
    { deltaTime: 0, meta: true, type: 'keySignature', key, scale },
    { deltaTime: 480, meta: true, type: 'endOfTrack' },
  ]],
}))

test('shows format counts, searches from home and opens setlist content only through View', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  const overview = page.getByRole('region', { name: 'Il tuo repertorio' })
  await expect(overview).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^(Brani|Backup)$/ })).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.locator('#import-files').setInputFiles([
    { name: 'Spartito.pdf', mimeType: 'application/pdf', buffer: pdf },
    { name: 'Studio.mid', mimeType: 'audio/midi', buffer: midi(2, 0) },
    { name: 'Canto.kar', mimeType: 'audio/midi', buffer: midi(0, 1) },
  ])
  await expect(page.getByRole('status').filter({ hasText: '3 brani importati' })).toBeVisible()
  for (const format of ['PDF', 'MID', 'KAR']) {
    await expect(overview.getByRole('group', { name: format, exact: true })).toHaveText(`1${format}`)
  }
  await expect(overview.getByRole('group', { name: 'Altro', exact: true })).toHaveText('0Altro')
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByLabel('Cerca brani').fill('Re maggiore')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('Studio')
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(page.getByLabel('Cerca brani')).toHaveValue('')
  await expect(page.getByRole('article').filter({ hasText: 'Canto' })).toContainText('La minore')
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toHaveCount(0)
  await page.getByLabel('Nome scaletta').fill('Serata')
  await page.getByRole('checkbox', { name: /Canto.kar/ }).check()
  await page.getByRole('checkbox', { name: /Studio.mid/ }).check()
  await page.getByRole('button', { name: 'Salva scaletta' }).click()
  const summary = page.getByRole('group', { name: 'Serata', exact: true })
  await expect(summary).toContainText('2 brani')
  await expect(summary.getByRole('listitem')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Canto', exact: true })).toHaveCount(0)
  await summary.getByRole('button', { name: 'View' }).click()
  await expect(page.getByRole('heading', { name: 'Serata', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toHaveCount(0)
  await expect(summary.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect(overview).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.getByLabel('Cerca brani').fill('Serata')
  await expect(summary.getByRole('button', { name: 'View' })).toBeVisible()
  await expect(summary.getByRole('listitem')).toHaveCount(0)
})

test('keeps edited keys and renamed KAR format through reimport, backup and offline reopening', async ({ context, page }) => {
  test.setTimeout(90_000)
  const source = { name: 'Canto.kar', mimeType: 'audio/midi', buffer: midi(-1, 0) }
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles(source)
  await expect(page.getByText('Fa maggiore', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importa musica' })).toHaveCount(0)
  // Simulate an existing record created before format metadata was stored.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('giranota', 3)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('scores', 'readwrite')
      const store = transaction.objectStore('scores')
      const records = store.getAll()
      records.onsuccess = () => {
        for (const record of records.result) { delete record.format; store.put(record, record.id) }
      }
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onabort = () => { db.close(); reject(transaction.error) }
    }
  }))
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Modifica dettagli' }).click()
  await page.getByLabel('Titolo', { exact: true }).fill('Canto rinominato')
  await page.getByLabel('Tonalità di esecuzione').fill('Sol minore')
  await page.getByRole('button', { name: 'Salva', exact: true }).click()
  await page.locator('#import-files').setInputFiles(source)
  await expect(page.getByRole('heading', { name: 'Canto rinominato' })).toBeVisible()
  await expect(page.getByText('Sol minore', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  const backup = page.getByRole('region', { name: 'Backup', exact: true })
  await backup.getByRole('button', { name: 'Esporta backup' }).click()
  const downloading = page.waitForEvent('download')
  await backup.getByRole('button', { name: 'Scarica backup' }).click()
  const path = await (await downloading).path()
  const archive = unzipSync(readFileSync(path))
  const manifest = JSON.parse(new TextDecoder().decode(archive['giranota-backup.json']))
  expect(manifest.scores[0].file).toMatch(/\.kar$/)
  await page.locator('#restore-backup').setInputFiles(path)
  await backup.getByRole('button', { name: 'Sostituisci', exact: true }).click()
  await backup.getByRole('button', { name: 'Conferma sostituzione' }).click()
  await page.getByRole('button', { name: /Indietro/ }).click()
  const overview = page.getByRole('region', { name: 'Il tuo repertorio' })
  await expect(overview.getByRole('group', { name: 'KAR', exact: true })).toHaveText('1KAR')
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 60_000 }).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(overview).toBeVisible()
  await expect(overview.getByRole('group', { name: 'KAR', exact: true })).toHaveText('1KAR')
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toContainText('Sol minore')
})

test('counts online sources as Other without contacting their players on the dashboard', async ({ page, context }) => {
  let requests = 0
  await context.route('https://www.youtube-nocookie.com/**', async route => {
    requests++
    await route.fulfill({ contentType: 'text/html', body: 'Player' })
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.getByRole('button', { name: 'Importa musica' }).click()
  await page.getByRole('button', { name: 'Link YouTube / Spotify' }).click()
  await page.getByLabel('Titolo', { exact: true }).fill('Video')
  await page.getByLabel('Collegamento musicale').fill('https://youtu.be/M7lc1UVf-VE')
  await page.getByRole('button', { name: 'Aggiungi alla biblioteca' }).click()
  await expect(page.getByTitle('Player YouTube')).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  const count = requests
  await expect(page.getByRole('region', { name: 'Il tuo repertorio' }).getByRole('group', { name: 'Altro' })).toHaveText('1Altro')
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(requests).toBe(count)
  for (const width of [820, 390, 290]) {
    await page.setViewportSize({ width, height: 1180 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
})

test('removes the original demo after importing a song', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByText('Pagina 1 di 3')).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  const total = page.locator('.dashboard-total strong')
  await expect(page.locator('.presentation')).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Brani|Backup)$/ })).toHaveCount(0)
  await expect(page.locator('a[href="/backup"]')).toHaveCount(0)
  await expect(total).toHaveCount(0)
  await page.locator('#import-files').setInputFiles({ name: 'Canto.mid', mimeType: 'audio/midi', buffer: midi(0, 1) })
  await expect(page.getByRole('heading', { name: 'Canto' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect(total).toHaveText('1')
  await expect(page.getByRole('group', { name: 'PDF', exact: true })).toHaveText('0PDF')
})

test('previews turn pages, follow a bar and scroll lyrics without importing', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  const preview = page.getByRole('region', { name: 'Anteprime del lettore' })
  await expect(preview).toContainText('Pagina 1 / 3')
  await page.clock.runFor(2300)
  await expect(preview).toContainText('Pagina 2 / 3')
  await page.clock.runFor(6000)
  await expect(preview).toContainText('Battuta 2 / 4')
  await page.clock.runFor(6000)
  await expect(preview.locator('.singing')).toHaveText('Un piano sveglia il mare')
  await preview.getByRole('button', { name: 'Ferma le anteprime' }).click()
  await page.clock.runFor(12000)
  await expect(preview.locator('.singing')).toHaveText('Un piano sveglia il mare')
  await preview.getByRole('button', { name: 'PDF' }).click()
  await expect(preview).toContainText('Pagina 1 / 3')
  await page.reload()
  await expect(preview).toBeVisible()
})

test('only a successful first import dismisses the presentation permanently', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  const first = page.getByRole('button', { name: /Importa il tuo primo brano/ })
  await expect(page.getByRole('button', { name: 'Avvia le anteprime' })).toBeVisible()
  await page.locator('#import-files').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('broken') })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(first).toBeEnabled()
  await first.click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await (await chooser).setFiles('public/demo/marea.mxl')
  await expect(page.getByText('Battuta 1 di 48')).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Rimuovi dal dispositivo' }).click()
  await page.getByRole('button', { name: 'Conferma rimozione' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(first).toHaveCount(0)
})
