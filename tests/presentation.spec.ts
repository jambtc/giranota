import { expect, test } from '@playwright/test'

// Collected on every page: with the production headers a blocked resource fails the test.
test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    (window as unknown as { cspViolations: string[] }).cspViolations = []
    document.addEventListener('securitypolicyviolation', event =>
      (window as unknown as { cspViolations: string[] }).cspViolations.push(event.violatedDirective + ' ' + event.blockedURI))
  })
})

const violations = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations)

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`KAR preview shows the lyrics at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await page.getByRole('button', { name: 'KAR', exact: true }).click()
    const sung = page.locator('.preview-lyrics .singing')
    await expect(sung).toBeVisible()
    await expect(sung).toHaveText('La sera scende blu')
    const style = await sung.evaluate(node => {
      const box = node.closest('.preview-lyrics')!
      return { color: getComputedStyle(node).color, mask: getComputedStyle(box).maskImage, opacity: getComputedStyle(node).opacity }
    })
    expect(style).toEqual({ color: 'rgb(255, 218, 157)', mask: 'none', opacity: '1' })
    await expect(page.locator('.preview-lyrics .near').first()).toHaveText('Un piano sveglia il mare')
    const box = await page.locator('.preview-lyrics').boundingBox()
    const line = await sung.boundingBox()
    expect(line!.y).toBeGreaterThan(box!.y)
    expect(line!.y + line!.height).toBeLessThan(box!.y + box!.height)
    expect(await violations(page)).toEqual([])
  })
}

test('sample score button says it is opening', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/demo/marea.pdf', async route => {
    await held
    await route.continue()
  })
  await page.goto('/')
  const button = page.getByRole('button', { name: 'Prova lo spartito demo' })
  await button.click()
  const opening = page.getByRole('button', { name: 'Apertura dello spartito…' })
  await expect(opening).toBeDisabled()
  await expect(opening).toHaveAttribute('aria-busy', 'true')
  release()
  await expect(page.locator('.pdf-page canvas, canvas').first()).toBeVisible({ timeout: 30000 })
  expect(await violations(page)).toEqual([])
})
