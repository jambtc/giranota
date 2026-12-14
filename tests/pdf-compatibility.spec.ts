import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('renders the demo when newer Map methods are missing in page and worker', async ({ context, page }) => {
  // Chrome 138 does not provide these newer Map methods.
  const removeNewMethods = `
    delete Map.prototype.getOrInsert;
    delete Map.prototype.getOrInsertComputed;
    delete WeakMap.prototype.getOrInsert;
    delete WeakMap.prototype.getOrInsertComputed;
  `
  await context.addInitScript(removeNewMethods)
  let workerRequested = false
  await context.route('**/*pdf.worker*.mjs*', async route => {
    workerRequested = true
    const response = await route.fetch()
    await route.fulfill({ response, body: removeNewMethods + await response.text() })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Prova lo spartito demo' }).click()
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  expect(workerRequested).toBe(true)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('img', { name: 'Pagina 2 di 3' })).toBeVisible()
})
