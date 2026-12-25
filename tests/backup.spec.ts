import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync, zipSync, type Zippable } from 'fflate'
import { linkBackup, sha } from './backup-fixtures'

const pdf = readFileSync(new URL('../public/demo/morning-study.pdf', import.meta.url))
const midi = readFileSync(new URL('./fixtures/lyrics-study.mid', import.meta.url))

async function importScore(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.locator('#import-files').setInputFiles({ name, mimeType, buffer })
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
}

async function setKey(page: Page, title: string, key: string) {
  const card = page.getByRole('article').filter({ hasText: title.replace(/\.pdf$/, '') })
  await card.getByRole('button', { name: 'Modifica dettagli' }).click()
  await page.getByLabel('Tonalità di esecuzione').fill(key)
  await page.getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(card).toContainText(`Tonalità di esecuzione · ${key}`)
}

test('exports a backup, then merges, replaces and restores it on an empty library', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await importScore(page, 'PDF study.pdf', 'application/pdf', pdf)
  await page.getByRole('button', { name: 'PDF study', exact: true }).click()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await page.getByLabel('Modalità timer').selectOption('custom')
  await page.getByLabel('Durata pagina 1 (secondi)').fill('42')
  await page.getByLabel('Durata pagina 2 (secondi)').fill('36')
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await setKey(page, 'PDF study.pdf', 'La minore')
  await importScore(page, 'MIDI study.mid', 'audio/midi', midi)
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await page.getByLabel('Nome scaletta').fill('Concerto')
  await page.getByRole('checkbox', { name: /PDF study\.pdf/ }).check()
  await page.getByRole('checkbox', { name: /MIDI study\.mid/ }).check()
  await page.getByRole('button', { name: 'Salva scaletta' }).click()

  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  const backup = page.getByRole('region', { name: 'Backup' })
  await expect(backup.getByText('Nessun backup esportato da questo dispositivo.')).toBeVisible()
  await backup.getByRole('button', { name: 'Esporta backup' }).click()
  await expect(backup.getByText('2 brani e 1 scalette, circa 1 MB.')).toBeVisible()
  const downloading = page.waitForEvent('download')
  await backup.getByRole('button', { name: 'Scarica backup' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^giranota-backup-\d{4}-\d{2}-\d{2}\.zip$/)
  const file = await download.path()
  await expect(backup.getByText(/Ultimo backup da questo dispositivo:/)).toBeVisible()

  const archive = unzipSync(readFileSync(file))
  const manifest = JSON.parse(Buffer.from(archive['giranota-backup.json']).toString('utf8'))
  expect(manifest).toMatchObject({ format: 'giranota-backup', version: 3 })
  expect(manifest.scores).toHaveLength(2)
  expect(manifest.scores.find((score: { type: string }) => score.type === 'pdf').pageTiming)
    .toEqual({ mode: 'custom', seconds: 30, pages: [42, 36] })
  expect(manifest.setlists[0]).toMatchObject({ name: 'Concerto' })
  expect(manifest.setlists[0].scoreIds).toHaveLength(2)

  await page.getByRole('button', { name: /Indietro/ }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await setKey(page, 'PDF study.pdf', 'Do')
  const midiCard = page.getByRole('article').filter({ hasText: 'MIDI study' })
  await midiCard.getByRole('button', { name: 'Rimuovi dal dispositivo' }).click()
  await midiCard.getByRole('button', { name: 'Conferma rimozione' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)

  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  await page.locator('#restore-backup').setInputFiles(file)
  await expect(backup.getByText('Il backup contiene 2 brani, 1 nuovi, e 1 scalette, 0 nuove.')).toBeVisible()
  await backup.getByRole('button', { name: 'Unisci' }).click()
  await expect(page.getByText('Ripristino completato: 1 brani aggiunti, 1 già presenti, 0 scalette aggiunte, 1 già presenti.')).toBeVisible()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article').filter({ hasText: 'PDF study' })).toContainText('Tonalità di esecuzione · Do')
  await page.getByRole('button', { name: 'Backup', exact: true }).click()

  await page.locator('#restore-backup').setInputFiles(file)
  await backup.getByRole('button', { name: 'Sostituisci' }).click()
  await expect(backup.getByText('Sostituisci elimina i brani e le scalette ora presenti sul dispositivo.')).toBeVisible()
  await backup.getByRole('button', { name: 'Conferma sostituzione' }).click()
  await expect(page.getByText('Ripristino completato: 2 brani aggiunti, 0 già presenti, 1 scalette aggiunte, 0 già presenti.')).toBeVisible()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await expect(page.getByRole('article').filter({ hasText: 'PDF study' })).toContainText('Tonalità di esecuzione · La minore')
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await expect(page.getByRole('group', { name: 'Concerto' }).getByRole('listitem')).toHaveCount(2)

  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('giranota')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'La tua musica sul leggio.' })).toBeVisible()
  await page.goto('/backup')
  const openingScore = await page.evaluateHandle(() => {
    const state = { visible: false }
    const observer = new MutationObserver(() => {
      if (document.body.textContent?.includes('Apertura dello spartito…')) state.visible = true
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    return { state, observer }
  })
  await page.locator('#restore-backup').setInputFiles(file)
  await page.getByRole('button', { name: 'Unisci' }).click()
  expect(await openingScore.evaluate(({ state, observer }) => {
    observer.disconnect()
    return state.visible
  })).toBe(false)
  await page.getByRole('button', { name: /Indietro/ }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await page.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'Inizia scaletta' }).click()
  await expect(page.getByText('Brano 1 di 2')).toBeVisible()
  await expect(page.getByText('La minore', { exact: true })).toBeVisible()
  await expect(page.getByText('Pagina 1: 42 s', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await expect(page.getByLabel('Durata pagina 2 (secondi)')).toHaveValue('36')
})

function backupZip(change: (manifest: Record<string, unknown>, files: Zippable) => void = () => undefined) {
  const manifest: Record<string, unknown> = {
    format: 'giranota-backup',
    version: 1,
    app: 'test',
    createdAt: '2026-12-10T00:00:00.000Z',
    scores: [{
      id: 'backup-pdf', type: 'pdf', name: 'Backup PDF', performanceKey: 'Mi', notes: '',
      file: 'files/0001.pdf', size: pdf.length, sha256: sha(pdf),
    }],
    setlists: [{ id: 'backup-list', name: 'Backup list', scoreIds: ['backup-pdf'] }],
  }
  const files: Zippable = { 'files/0001.pdf': [new Uint8Array(pdf), { level: 0 }] }
  change(manifest, files)
  files['giranota-backup.json'] = [new TextEncoder().encode(JSON.stringify(manifest)), { level: 0 }]
  return Buffer.from(zipSync(files))
}

const firstScore = (manifest: Record<string, unknown>) => (manifest.scores as Record<string, unknown>[])[0]

test('rejects damaged or crafted backups without changing the library', async ({ page }) => {
  test.setTimeout(90_000)
  const brokenPdf = Buffer.from('%PDF-1.7\nnot really a pdf')
  const invalidSong = 'Impossibile verificare il brano 1 (Backup PDF). La biblioteca non è stata modificata.'
  const cases: [string, Buffer, string?][] = [
    ['not a zip', Buffer.from('plain text, not an archive')],
    ['missing manifest', Buffer.from(zipSync({ 'files/0001.pdf': [new Uint8Array(pdf), { level: 0 }] }))],
    ['future version', backupZip(manifest => { manifest.version = 4 }), 'Questo backup è stato creato da una versione più recente di GiraNota. Aggiorna l’app e riprova.'],
    ['wrong digest', backupZip(manifest => { firstScore(manifest).sha256 = '0'.repeat(64) })],
    ['missing file', backupZip((_, files) => { delete files['files/0001.pdf'] })],
    ['title too long', backupZip(manifest => { firstScore(manifest).name = 'x'.repeat(201) })],
    ['invalid timing', backupZip(manifest => { firstScore(manifest).pageTiming = { mode: 'custom', seconds: 30, pages: [0, 5] } })],
    ['timing page mismatch', backupZip(manifest => { firstScore(manifest).pageTiming = { mode: 'custom', seconds: 30, pages: [5] } }), invalidSong],
    ['unknown setlist entry', backupZip(manifest => {
      (manifest.setlists as Record<string, unknown>[])[0].scoreIds = ['missing']
    })],
    ['invalid pdf', backupZip((manifest, files) => {
      Object.assign(firstScore(manifest), { size: brokenPdf.length, sha256: sha(brokenPdf) })
      files['files/0001.pdf'] = [new Uint8Array(brokenPdf), { level: 0 }]
    }), invalidSong],
    ['invalid MIDI after a valid one', backupZip((manifest, files) => {
      const bad = Buffer.from('MThd')
      for (const [index, bytes] of [midi, bad].entries()) {
        const file = 'files/' + index + '.mid'
        files[file] = [new Uint8Array(bytes), { level: 0 }]
        ;(manifest.scores as unknown[]).push({ id: 'midi' + index, type: 'midi', file, name: 'Study',
          performanceKey: '', notes: '', size: bytes.length, sha256: sha(bytes) })
      }
    }), 'Impossibile verificare il brano 3 (Study). La biblioteca non è stata modificata.'],
    ['compressed entry', backupZip((_, files) => { files['files/0001.pdf'] = [new Uint8Array(pdf), { level: 9 }] })],
    ['instruments on a PDF', backupZip(manifest => { firstScore(manifest).muted = [0] })],
    ['repeated instrument', backupZip((manifest, files) => {
      files['files/0002.mid'] = [new Uint8Array(midi), { level: 0 }]
      ;(manifest.scores as unknown[]).push({ id: 'midi-parts', type: 'midi', file: 'files/0002.mid', name: 'Study',
        performanceKey: '', notes: '', size: midi.length, sha256: sha(midi), muted: [0, 0] })
    })],
    ['instrument missing from the song', backupZip((manifest, files) => {
      files['files/0002.mid'] = [new Uint8Array(midi), { level: 0 }]
      ;(manifest.scores as unknown[]).push({ id: 'midi-parts', type: 'midi', file: 'files/0002.mid', name: 'Study',
        performanceKey: '', notes: '', size: midi.length, sha256: sha(midi), muted: [15] })
    }), 'Impossibile verificare il brano 2 (Study). La biblioteca non è stata modificata.'],
  ]

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await importScore(page, 'PDF study.pdf', 'application/pdf', pdf)
  await setKey(page, 'PDF study.pdf', 'La minore')

  for (const [name, buffer, message] of cases) {
    await test.step(name, async () => {
      await page.reload()
      await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
      await page.getByRole('button', { name: 'Backup', exact: true }).click()
      const backup = page.getByRole('region', { name: 'Backup' })
      await page.locator('#restore-backup').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer })
      await expect(backup.getByRole('alert')).toHaveText(message ??
        'Il file non è un backup valido di GiraNota. La biblioteca non è stata modificata.')
      await expect(backup.getByRole('button', { name: 'Unisci' })).toHaveCount(0)
      await page.getByRole('button', { name: /Indietro/ }).click()
      await expect(page.getByRole('article')).toHaveCount(1)
      await expect(page.getByRole('article')).toContainText('Tonalità di esecuzione · La minore')
    })
  }

  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  await page.locator('#restore-backup').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: backupZip() })
  await page.getByRole('button', { name: 'Unisci' }).click()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Backup list' })).toBeVisible()
})

test('restores more than 5000 songs and rejects backups above 20000 songs', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/backup')
  const backup = page.getByRole('region', { name: 'Backup' })
  await page.locator('#restore-backup').setInputFiles({ name: 'big.zip', mimeType: 'application/zip', buffer: linkBackup(20_001) })
  await expect(backup.getByRole('alert')).toHaveText('Il file non è un backup valido di GiraNota. La biblioteca non è stata modificata.')
  await page.locator('#restore-backup').setInputFiles({ name: 'large.zip', mimeType: 'application/zip', buffer: linkBackup(5001) })
  await expect(backup.getByRole('button', { name: 'Unisci' })).toBeVisible({ timeout: 90_000 })
  await expect(backup).toContainText('5001')
})

function rezip(buffer: Buffer, change: (manifest: Record<string, unknown>) => void) {
  const files: Zippable = {}
  for (const [name, data] of Object.entries(unzipSync(buffer))) files[name] = [data, { level: 0 }]
  const manifest = JSON.parse(Buffer.from(files['giranota-backup.json'][0] as Uint8Array).toString('utf8'))
  change(manifest)
  files['giranota-backup.json'] = [new TextEncoder().encode(JSON.stringify(manifest)), { level: 0 }]
  return Buffer.from(zipSync(files))
}

test('splits a large library into numbered parts and restores them together', async ({ page }) => {
  test.setTimeout(300_000)
  await page.goto('/backup')
  const backup = page.getByRole('region', { name: 'Backup' })
  await page.locator('#restore-backup').setInputFiles({ name: 'large.zip', mimeType: 'application/zip',
    buffer: linkBackup(5001, [{ id: 'gig', name: 'Gig', scoreIds: ['link-5000', 'link-0'] }]) })
  await backup.getByRole('button', { name: 'Unisci' }).click({ timeout: 90_000 })
  await expect(page.getByText(/Ripristino completato: 5001 brani aggiunti/)).toBeVisible({ timeout: 90_000 })

  await page.goto('/backup')
  await backup.getByRole('button', { name: 'Esporta backup' }).click()
  const downloads: string[][] = []
  page.on('download', download => void download.path().then(path => downloads.push([download.suggestedFilename(), path])))
  await backup.getByRole('button', { name: 'Scarica backup' }).click()
  await expect(backup.getByText('Backup salvato in 2 file. Conservali insieme: per ripristinare tutta la biblioteca servono tutti.'))
    .toBeVisible({ timeout: 120_000 })
  await expect.poll(() => downloads.length).toBe(2)
  downloads.sort(([a], [b]) => a.localeCompare(b))
  expect(downloads[0][0]).toMatch(/^giranota-backup-\d{4}-\d{2}-\d{2}-parte-1-di-2\.zip$/)
  expect(downloads[1][0]).toMatch(/^giranota-backup-\d{4}-\d{2}-\d{2}-parte-2-di-2\.zip$/)
  const [one, two] = downloads.map(([, path]) => readFileSync(path))
  const manifest = (file: Buffer) => JSON.parse(Buffer.from(unzipSync(file)['giranota-backup.json']).toString('utf8'))
  const [first, second] = [manifest(one), manifest(two)]
  expect(first.scores).toHaveLength(5000)
  expect(second.scores).toHaveLength(1)
  expect(first.part).toMatchObject({ index: 1, total: 2 })
  expect(second.part).toEqual({ ...first.part, index: 2 })
  expect(first.setlists).toEqual([{ id: 'gig', name: 'Gig', scoreIds: ['link-5000', 'link-0'] }])
  expect(second.setlists).toEqual([])
  const ids = new Set(first.scores.map((score: { id: string }) => score.id))
  expect(ids.has('link-5000') && ids.has('link-0')).toBe(true)

  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('giranota')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  }))
  await page.goto('/backup')
  const foreign = rezip(two, data => { (data.part as Record<string, unknown>).id = 'another-backup' })
  await page.locator('#restore-backup').setInputFiles([
    { name: 'a.zip', mimeType: 'application/zip', buffer: one },
    { name: 'b.zip', mimeType: 'application/zip', buffer: foreign },
  ])
  await expect(backup.getByRole('alert')).toHaveText('I file scelti non sono parti dello stesso backup. Seleziona solo le parti di un backup.',
    { timeout: 90_000 })

  await page.locator('#restore-backup').setInputFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: two })
  await expect(backup.getByText('Parti selezionate: 1 di 2.')).toBeVisible()
  await expect(backup.getByText(/Mancano alcune parti/)).toBeVisible()
  await expect(backup.getByRole('button', { name: 'Sostituisci' })).toBeDisabled()
  await backup.getByRole('button', { name: 'Annulla' }).click()

  await page.locator('#restore-backup').setInputFiles([
    { name: 'b.zip', mimeType: 'application/zip', buffer: two },
    { name: 'a.zip', mimeType: 'application/zip', buffer: one },
  ])
  await expect(backup.getByText('Parti selezionate: 2 di 2.')).toBeVisible({ timeout: 90_000 })
  await expect(backup.getByText(/Mancano alcune parti/)).toHaveCount(0)
  await backup.getByRole('button', { name: 'Sostituisci' }).click()
  await backup.getByRole('button', { name: 'Conferma sostituzione' }).click()
  await expect(page.getByText('Ripristino completato: 5001 brani aggiunti, 0 già presenti, 1 scalette aggiunte, 0 già presenti.'))
    .toBeVisible({ timeout: 90_000 })
})
