import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const fixture = fileURLToPath(new URL('../public/demo/morning-study.pdf', import.meta.url))

test('opens a scanned PDF, turns pages by touch and keyboard, then reopens offline', async ({ context, page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles(fixture)

  const currentPage = page.getByRole('status').filter({ hasText: /^Pagina / })
  await expect(currentPage).toHaveText('Pagina 1 di 3')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()

  await page.getByRole('region', { name: 'Spartito' }).getByRole('button', { name: 'Pagina successiva' }).tap()
  await expect(currentPage).toHaveText('Pagina 2 di 3')
  await expect(page.getByRole('img', { name: 'Pagina 2 di 3' })).toBeVisible()
  await page.keyboard.press('PageDown')
  await expect(currentPage).toHaveText('Pagina 3 di 3')
  await expect(page.getByRole('img', { name: 'Pagina 3 di 3' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Pagina successiva' })).toBeDisabled()
  await page.keyboard.press('ArrowLeft')
  await expect(currentPage).toHaveText('Pagina 2 di 3')

  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await context.setOffline(true)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto('/')
  await expect(reopened.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(reopened.getByRole('img', { name: 'Pagina 1 di 3' })).toHaveCount(0)
  await reopened.getByRole('button', { name: 'Brani', exact: true }).click()
  await reopened.getByRole('button', { name: 'morning-study', exact: true }).click()
  await expect(reopened.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await expect(reopened.getByText('Pronto offline')).toBeVisible()
})

test('timer counts in, continues after a manual turn and stops at the last page', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await page.getByLabel('Secondi per pagina').fill('2')
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await expect(page.getByText(/^Avvio tra/)).toBeVisible()

  await page.clock.runFor(4500)
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 1 di 3')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Pausa timer' })).toBeEnabled()
  await expect(page.getByText(/^Avvio tra/)).toHaveCount(0)
  await page.clock.runFor(1900)
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 2 di 3')

  await page.clock.runFor(100)
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 3 di 3')
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeDisabled()
})

test('rejects invalid PDFs without replacing the open score', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.locator('#import-files').setInputFiles({
    name: 'invalid.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('not a PDF'),
  })
  await expect(page.getByRole('alert')).toHaveText('Scegli un file PDF fino a 50 MB.')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()

  await page.locator('#import-files').setInputFiles({
    name: 'damaged.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\ntruncated PDF'),
  })
  await expect(page.getByRole('alert')).toContainText('Impossibile aprire il PDF')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
})

test('keeps multiple PDFs, editable performance details and opens them offline from home', async ({ context, page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.locator('#import-files').setInputFiles(fixture)
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Modifica dettagli' }).click()
  await page.getByLabel('Titolo', { exact: true }).fill('Debussy')
  await page.getByLabel('Tonalità di esecuzione').fill('Mi maggiore')
  await page.getByLabel('Note di esecuzione').fill('Piano + strings\nBank 2, programma 14')
  await page.getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(page.getByText('Piano + strings', { exact: false })).toBeVisible()

  const original = await page.evaluate(async () => {
    const response = await fetch('/demo/morning-study.pdf')
    return Array.from(new Uint8Array(await response.arrayBuffer()))
  })
  // A distinct, valid PDF byte stream exercises separate library storage.
  await page.locator('#import-files').setInputFiles({
    name: 'Second score.pdf', mimeType: 'application/pdf',
    buffer: Buffer.concat([Buffer.from(original), Buffer.from('\n% second document\n')]),
  })
  await expect(page.getByRole('heading', { name: 'Second score.pdf' })).toBeVisible()
  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  await page.getByRole('button', { name: 'Debussy', exact: true }).click()
  await expect(page.getByText('Mi maggiore', { exact: true })).toBeVisible()
  await page.getByText('Note di esecuzione', { exact: true }).click()
  await expect(page.getByText('Bank 2, programma 14', { exact: false })).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Debussy', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Debussy' })).toBeVisible()
  await expect(page.getByText('Mi maggiore', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByLabel('Cerca brani').fill('Second')
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Second score', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  const second = page.getByRole('article').filter({ hasText: 'Second score' })
  await second.getByRole('button', { name: 'Rimuovi dal dispositivo' }).click()
  await second.getByRole('button', { name: 'Conferma rimozione' }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.reload()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Debussy', exact: true })).toBeVisible()
})

test('migrates the last PDF saved by the first prototype', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.evaluate(async () => {
    const blob = await (await fetch('/demo/morning-study.pdf')).blob()
    await new Promise<void>((resolve, reject) => {
      const deletion = indexedDB.deleteDatabase('giranota')
      deletion.onsuccess = () => resolve()
      deletion.onerror = () => reject(deletion.error)
    })
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('giranota', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('scores')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('scores', 'readwrite')
        transaction.objectStore('scores').put({ name: 'Legacy PDF', blob }, 'last')
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onabort = () => reject(transaction.error)
      }
    })
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await page.getByRole('button', { name: 'Legacy PDF', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Legacy PDF' })).toBeVisible()
})
