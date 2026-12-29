import { expect, test } from '@playwright/test'

const site = 'https://giranota.jamprojects.it/'

test('robots.txt and sitemap.xml are real files', async ({ request }) => {
  const robots = await request.get('/robots.txt')
  expect(robots.headers()['content-type']).toContain('text/plain')
  expect(await robots.text()).toContain('Sitemap: ' + site + 'sitemap.xml')
  const sitemap = await request.get('/sitemap.xml')
  expect(sitemap.headers()['content-type']).toMatch(/xml/)
  const xml = await sitemap.text()
  expect(xml).toMatch(/^<\?xml/)
  expect(xml).toContain('<loc>' + site + '</loc>')
  expect(xml).toContain('<loc>' + site + 'privacy</loc>')
})

test('Open Graph and SoftwareApplication data', async ({ request }) => {
  const html = await (await request.get('/')).text()
  for (const name of ['og:title', 'og:description', 'og:url', 'og:image']) expect(html).toContain('property="' + name + '"')
  const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
  expect(json).not.toBeNull()
  const data = JSON.parse(json![1])
  expect(data['@type']).toBe('SoftwareApplication')
  expect(data.url).toBe(site)
})

test('home without JavaScript shows the same texts as the app', async ({ browser }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false, locale: 'it-IT' })
  const page = await plain.newPage()
  await page.goto('/')
  const read = (p: typeof page) => Promise.all([
    p.locator('.presentation h1').innerText(),
    p.locator('.presentation .intro').innerText(),
    p.locator('.app-info p').innerText(),
    p.locator('.app-info a').getAttribute('href'),
  ])
  const staticTexts = await read(page)
  await plain.close()
  const app = await browser.newContext({ locale: 'it-IT' })
  const live = await app.newPage()
  await live.goto('/')
  await expect(live.locator('.showcase')).toBeVisible()
  expect(await read(live)).toEqual(staticTexts)
  expect(staticTexts[3]).toBe('/privacy')
  await app.close()
})
