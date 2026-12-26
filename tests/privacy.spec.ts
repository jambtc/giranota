import { expect, test } from '@playwright/test'

test('privacy notice opened from a .html link', async ({ page }) => {
  await page.goto('/privacy.html')
  await expect(page.getByRole('heading', { name: 'Informativa sulla privacy' })).toBeVisible()
  await expect(page.locator('.presentation')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/privacy')
  await expect(page).toHaveTitle(/Informativa sulla privacy/)
})

for (const [locale, title] of [['it-IT', 'Informativa sulla privacy'], ['en-US', 'Privacy notice']]) {
  test('public and offline privacy page in ' + locale, async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await context.addInitScript(lang => Object.defineProperty(navigator, 'languages', { value: [lang] }), locale)
    const external: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.protocol.startsWith('http') && url.origin !== new URL(page.url() === 'about:blank' ? request.url() : page.url()).origin) external.push(url.hostname)
    })
    await page.goto('/')
    const link = page.getByRole('link', { name: title })
    await expect(link).toHaveAttribute('href', '/privacy')
    await link.click()
    const heading = page.getByRole('heading', { name: title })
    await expect(heading).toBeVisible()
    await expect(page.locator('main')).not.toContainText(/Bozza|Da confermare|Draft|Pending confirmation/i)
    await expect(page.locator('main')).toContainText(locale === 'it-IT' ? 'legittimo interesse' : 'legitimate interest')
    await expect(page.getByText(/Sergio Casizzone/)).toContainText('privacy@jamprojects.it')
    await expect(page.getByText(/drive\.appdata/)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 60000 }).toBe(true)
    await context.setOffline(true)
    await page.reload()
    await expect(heading).toBeVisible()
    expect(external).toEqual([])
    await page.getByRole('link', { name: 'GiraNota' }).click()
    await expect(page.locator('.presentation')).toBeVisible()
    await expect(page.locator('.backup-icon')).toHaveCount(0)
    await page.goto('/backup')
    await expect(link).toHaveAttribute('href', '/privacy')
  })
}
