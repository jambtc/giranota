import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { defaultPageTiming, parsePageTiming } from '../src/timing'

const pdf = readFileSync(new URL('../public/demo/marea.pdf', import.meta.url))

async function setCustomTiming(page: Page, first: string, second: string) {
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await page.getByLabel('Modalità timer').selectOption('custom')
  await page.getByLabel('Durata pagina 1 (secondi)').fill(first)
  await page.getByLabel('Durata pagina 2 (secondi)').fill(second)
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

test('validates bounded page timings and their correspondence to the PDF', () => {
  expect(parsePageTiming(defaultPageTiming(), 3)).toEqual({ mode: 'uniform', seconds: 30, pages: [] })
  expect(parsePageTiming({ mode: 'custom', seconds: 30, pages: [2, 600] }, 3).pages).toEqual([2, 600])
  for (const value of [null, [], {},
    { mode: 'other', seconds: 30, pages: [] },
    { mode: 'uniform', seconds: '30', pages: [] },
    { mode: 'uniform', seconds: 30, pages: [5] },
    { mode: 'custom', seconds: 30, pages: [5] },
    { mode: 'custom', seconds: 30, pages: Array(300).fill(5) },
    { mode: 'custom', seconds: 30, pages: Array(2) },
    ...[0, 1, 601, 2.5, Infinity, NaN, '5', null].map(value => ({ mode: 'custom', seconds: 30, pages: [value, 5] })),
  ]) expect(() => parsePageTiming(value, 3)).toThrow('Invalid page timing')
})

test('turns each page after its own duration, continues on manual correction and stops at the end', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await setCustomTiming(page, '2', '5')
  const current = page.getByRole('status').filter({ hasText: /^Pagina / })
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await expect(page.getByRole('button', { name: 'Tempi pagina', exact: true })).toBeDisabled()
  await page.clock.runFor(4900)
  await expect(current).toHaveText('Pagina 1 di 3')
  await page.clock.runFor(100)
  await expect(current).toHaveText('Pagina 2 di 3')
  await page.clock.runFor(4900)
  await expect(current).toHaveText('Pagina 2 di 3')
  await page.clock.runFor(100)
  await expect(current).toHaveText('Pagina 3 di 3')
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Pausa timer' })).toHaveCount(0)

  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeEnabled()
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await page.clock.runFor(7900)
  await expect(current).toHaveText('Pagina 2 di 3')
  await page.keyboard.press('ArrowLeft')
  await expect(current).toHaveText('Pagina 1 di 3')
  await expect(page.getByRole('button', { name: 'Pausa timer' })).toBeEnabled()
  await page.clock.runFor(1900)
  await expect(current).toHaveText('Pagina 1 di 3')
  await page.clock.runFor(100)
  await expect(current).toHaveText('Pagina 2 di 3')
  await page.getByRole('button', { name: 'Pausa timer' }).click()
  await page.clock.runFor(10_000)
  await expect(current).toHaveText('Pagina 2 di 3')
})

test('touch replaces the pending deadline with the new page duration without another count-in', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await setCustomTiming(page, '2', '5')
  const current = page.getByRole('status').filter({ hasText: /^Pagina / })
  const next = page.getByRole('region', { name: 'Spartito' }).getByRole('button', { name: 'Pagina successiva' })
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await page.clock.runFor(4900)
  await next.tap()
  await expect(current).toHaveText('Pagina 2 di 3')
  await expect(page.getByText('Cambio tra 5 s', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Avvio tra/)).toHaveCount(0)
  await page.clock.runFor(4900)
  await expect(current).toHaveText('Pagina 2 di 3')
  await page.clock.runFor(100)
  await expect(current).toHaveText('Pagina 3 di 3')
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeDisabled()

  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await page.clock.runFor(1000)
  await next.tap()
  await expect(page.getByText('Cambio tra 5 s', { exact: true })).toBeVisible()
  await page.clock.runFor(1000)
  await next.tap()
  await expect(current).toHaveText('Pagina 3 di 3')
  await expect(page.getByRole('button', { name: 'Pausa timer' })).toHaveCount(0)
  await page.clock.runFor(10_000)
  await expect(current).toHaveText('Pagina 3 di 3')
})

test('saves timings per PDF, preserves them on reimport and reopens them offline', async ({ page, context }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await setCustomTiming(page, '42', '36')
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.locator('#import-files').setInputFiles({
    name: 'Another score.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([pdf, Buffer.from('\n% another score\n')]),
  })
  await expect(page.getByText('30 s per pagina', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await page.getByLabel('Secondi per pagina').fill('12')
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(page.getByText('12 s per pagina', { exact: true })).toBeVisible()

  await page.locator('#import-files').setInputFiles({ name: 'Original again.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page.getByText('Pagina 1: 42 s', { exact: true })).toBeVisible()
  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Marea di vetro', exact: true }).click()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await expect(page.getByLabel('Modalità timer')).toHaveValue('custom')
  await expect(page.getByLabel('Durata pagina 1 (secondi)')).toHaveValue('42')
  await expect(page.getByLabel('Durata pagina 2 (secondi)')).toHaveValue('36')
  await page.getByRole('button', { name: 'Annulla', exact: true }).click()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Another score', exact: true }).click()
  await expect(page.getByText('12 s per pagina', { exact: true })).toBeVisible()
})

test('rejects invalid durations and cancelling or Escape preserves saved timing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await setCustomTiming(page, '42', '36')
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  const first = page.getByLabel('Durata pagina 1 (secondi)')
  for (const value of ['', '1', '601', '2.5']) {
    await first.fill(value)
    await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(await first.evaluate(input => (input as HTMLInputElement).validity.valid)).toBe(false)
  }
  await first.fill('10')
  await page.getByRole('button', { name: 'Annulla', exact: true }).click()
  await expect(page.getByText('Pagina 1: 42 s', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await expect(first).toHaveValue('42')
  await page.getByLabel('Modalità timer').selectOption('uniform')
  await page.getByLabel('Secondi per pagina').fill('7')
  await page.getByRole('button', { name: 'Annulla', exact: true }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Pagina 1: 42 s', { exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 1 di 3')
})

test('pauses custom timing when hidden and restarts the full duration on the current page', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await setCustomTiming(page, '2', '5')
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await page.clock.runFor(4500)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.runFor(10_000)
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeEnabled()
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 1 di 3')
  await page.evaluate(() => {
    delete (document as unknown as { hidden?: boolean }).hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByRole('button', { name: 'Avvia timer' }).click()
  await page.clock.runFor(4900)
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 1 di 3')
  await page.clock.runFor(100)
  await expect(page.getByRole('status').filter({ hasText: /^Pagina / })).toHaveText('Pagina 2 di 3')
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.clock.runFor(10_000)
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('button', { name: 'Avvia timer' })).toBeEnabled()
})

test('keeps saved timing when storage fails and allows retry', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Tempi pagina', exact: true }).click()
  await page.getByLabel('Secondi per pagina').fill('8')
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      IDBObjectStore.prototype.put = put
      throw new DOMException('Storage full', 'QuotaExceededError')
    }
  })
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Impossibile salvare i tempi pagina. Riprova.')
  await expect(page.getByText('30 s per pagina', { exact: true })).toBeAttached()
  await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('8 s per pagina', { exact: true })).toBeVisible()
})
