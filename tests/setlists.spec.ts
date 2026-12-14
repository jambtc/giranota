import { expect, test } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeMidi } from 'midi-file'

const pdf = readFileSync(new URL('../public/demo/morning-study.pdf', import.meta.url))
const midi = readFileSync(new URL('./fixtures/lyrics-study.mid', import.meta.url))

test('orders a mixed setlist, reads offline, navigates and removes deleted songs from the setlist', async ({ context, page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({ name: 'PDF study.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  const card = page.getByRole('article').filter({ hasText: 'PDF study' })
  await card.getByRole('button', { name: 'Modifica dettagli' }).click()
  await page.getByLabel('Tonalità di esecuzione').fill('La minore')
  await page.getByLabel('Note di esecuzione').fill('Piano, banco 1')
  await page.getByRole('button', { name: 'Salva', exact: true }).click()
  await page.locator('#import-files').setInputFiles({ name: 'MIDI study.mid', mimeType: 'audio/midi', buffer: midi })
  await expect(page.getByRole('region', { name: 'Testo sincronizzato' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()

  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  const lists = page.getByRole('region', { name: 'Scalette', exact: true })
  const detail = page.getByRole('region', { name: 'Concerto', exact: true })
  await lists.getByRole('button', { name: 'Nuova scaletta' }).click()
  const editor = page.getByRole('region', { name: 'Nuova scaletta' })
  await editor.getByLabel('Nome scaletta').fill('Concerto')
  await editor.getByRole('checkbox', { name: /PDF study\.pdf/ }).check()
  await editor.getByRole('checkbox', { name: /MIDI study\.mid/ }).check()
  await expect(editor.getByText('2 brani selezionati')).toBeVisible()
  await editor.getByRole('button', { name: 'Salva scaletta' }).click()
  await lists.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await expect(detail.getByRole('listitem').first()).toContainText('PDF study.pdf')

  await detail.getByRole('button', { name: 'Modifica ordine' }).click()
  const order = page.getByRole('region', { name: 'Modifica ordine' })
  await order.getByRole('listitem').nth(1).getByRole('button', { name: 'Sposta su' }).click()
  await expect(order.getByText('Ordine salvato.')).toBeVisible()
  await expect(order.getByRole('listitem').first()).toContainText('MIDI study.mid')
  await order.getByRole('button', { name: 'Torna alla scaletta' }).click()
  await expect(detail.getByRole('listitem').first()).toContainText('MIDI study.mid')
  await detail.getByRole('button', { name: 'Inizia scaletta' }).click()
  await expect(page.getByRole('heading', { name: 'MIDI study.mid' })).toBeVisible()
  await expect(page.getByText('Brano 1 di 2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Brano precedente' })).toBeDisabled()
  await page.getByRole('button', { name: 'Brano successivo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await expect(page.getByText('La minore', { exact: true })).toBeVisible()
  await page.getByText('Note di esecuzione', { exact: true }).click()
  await expect(page.getByText('Piano, banco 1', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Brano successivo' })).toBeDisabled()

  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Indietro' }).click()
  await expect(detail.getByRole('listitem')).toHaveCount(2)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await lists.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await detail.getByRole('button', { name: 'Inizia scaletta' }).click()
  await expect(page.getByRole('heading', { name: 'MIDI study.mid' })).toBeVisible()
  await page.getByRole('button', { name: 'Brano successivo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await card.getByRole('button', { name: 'Rimuovi dal dispositivo' }).click()
  await card.getByRole('button', { name: 'Conferma rimozione' }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await lists.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await expect(detail.getByRole('listitem')).toHaveCount(1)
  await expect(detail.getByRole('listitem')).toContainText('MIDI study.mid')
  await page.reload()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await lists.getByRole('group', { name: 'Concerto' }).getByRole('button', { name: 'View' }).click()
  await expect(detail.getByRole('listitem')).toHaveCount(1)
  await detail.getByRole('button', { name: 'Elimina scaletta' }).click()
  await detail.getByRole('button', { name: 'Conferma rimozione' }).click()
  await expect(lists.getByRole('group', { name: 'Concerto' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
})

test('upgrades the existing version 2 library and keeps performance details', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.evaluate(async () => {
    const blob = await (await fetch('/demo/morning-study.pdf')).blob()
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('giranota')
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('giranota', 2)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('scores')
        request.result.createObjectStore('settings')
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction(['scores', 'settings'], 'readwrite')
        transaction.objectStore('scores').put({
          id: 'existing', name: 'Existing PDF', performanceKey: 'Re', notes: 'Piano', blob,
        }, 'existing')
        transaction.objectStore('settings').put('existing', 'last')
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onabort = () => reject(transaction.error)
      }
    })
  })
  await page.reload()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Existing PDF', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Existing PDF' })).toBeVisible()
  await expect(page.getByText('Re', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await page.getByLabel('Nome scaletta').fill('Upgrade')
  await page.getByRole('checkbox', { name: /Existing PDF/ }).check()
  await page.getByRole('button', { name: 'Salva scaletta' }).click()
  await page.getByRole('group', { name: 'Upgrade' }).getByRole('button', { name: 'View' }).click()
  await page.getByRole('button', { name: 'Inizia scaletta' }).click()
  await page.getByText('Note di esecuzione', { exact: true }).click()
  await expect(page.getByText('Piano', { exact: true })).toBeVisible()
})

test('imports a folder and multiple files, then builds setlists from pages and other setlists', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  const folder = testInfo.outputPath('music')
  mkdirSync(folder, { recursive: true })
  for (let index = 1; index <= 11; index += 1) {
    const number = String(index).padStart(2, '0')
    writeFileSync(join(folder, `Brano ${number}.pdf`), Buffer.concat([pdf, Buffer.from(`\n%copy ${number}\n`)]))
  }
  writeFileSync(join(folder, 'appunti.txt'), 'not music')
  writeFileSync(join(folder, 'rotto.pdf'), 'not a pdf')

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Importa musica' }).click()
  await page.getByRole('button', { name: 'Cartella' }).click()
  await (await chooser).setFiles(folder)
  await expect(page.getByRole('status').filter({ hasText: '11 brani importati, 2 file ignorati.' })).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(11)

  await page.locator('#import-files').setInputFiles([
    { name: 'Canto.mid', mimeType: 'audio/midi', buffer: midi },
    { name: 'Brano 12.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([pdf, Buffer.from('\n%copy 12\n')]) },
  ])
  await expect(page.getByRole('status').filter({ hasText: '2 brani importati, 0 file ignorati.' })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(13)

  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  const editor = page.getByRole('region', { name: 'Nuova scaletta' })
  await editor.getByLabel('Nome scaletta').fill('Prova')
  await expect(editor.getByRole('checkbox')).toHaveCount(10)
  await editor.getByRole('checkbox', { name: 'Brano 01.pdf' }).check()
  const pages = editor.getByRole('navigation', { name: 'Pagine dei brani' })
  await pages.getByRole('button', { name: 'Pagina successiva' }).click()
  await expect(pages.getByText('Pagina 2 di 2')).toBeVisible()
  await editor.getByRole('checkbox', { name: 'Canto.mid' }).check()
  await expect(editor.getByText('2 brani selezionati')).toBeVisible()
  await editor.getByRole('button', { name: 'Salva scaletta' }).click()

  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await editor.getByLabel('Nome scaletta').fill('Bis')
  await editor.getByLabel('Brani da').selectOption({ label: 'Prova' })
  await expect(editor.getByRole('checkbox')).toHaveCount(2)
  await editor.getByRole('checkbox', { name: 'Brano 01.pdf' }).check()
  await editor.getByRole('checkbox', { name: 'Canto.mid' }).check()
  await editor.getByRole('button', { name: 'Salva scaletta' }).click()
  await page.getByRole('group', { name: 'Bis' }).getByRole('button', { name: 'View' }).click()
  await expect(page.getByRole('group', { name: 'Bis' }).getByRole('listitem')).toHaveCount(2)
})

test('imports every supported file in a folder containing more than 300 songs', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const folder = testInfo.outputPath('large-music')
  mkdirSync(folder, { recursive: true })
  for (let index = 1; index <= 301; index++) {
    writeFileSync(join(folder, `Song ${index}.mid`), Buffer.from(writeMidi({
      header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
      tracks: [[
        { deltaTime: 0, type: 'trackName', meta: true, text: `Song ${index}` },
        { deltaTime: 480, type: 'endOfTrack', meta: true },
      ]],
    })))
  }
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-folder').setInputFiles(folder)
  await expect(page.getByRole('status').filter({ hasText: '301 brani importati, 0 file ignorati.' })).toBeVisible({ timeout: 100_000 })
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(50)
  await expect(page.getByText('Pagina 1 di 7')).toBeVisible()
  await page.getByRole('button', { name: 'Pagina successiva' }).click()
  const song = page.locator('.score-link').nth(30)
  await song.scrollIntoViewIfNeeded()
  const scroll = await page.evaluate(() => window.scrollY)
  await song.click()
  await page.getByRole('button', { name: 'Indietro' }).click()
  await expect(page.getByText('Pagina 2 di 7')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scroll)
})
