import { expect, test, type Page } from '@playwright/test'

const video = 'QFV425h2yQU'
const song = '4uLU6hMCjMI75M1A2tKUQC'

async function openForm(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Importa musica' }).click()
  await page.getByRole('button', { name: 'Link YouTube / Spotify' }).click()
}

test('suggests official titles for YouTube and Spotify and saves a manual correction', async ({ context, page }) => {
  const requests: string[] = []
  await context.route(/https:\/\/(www\.youtube\.com|open\.spotify\.com)\/oembed\?/, async route => {
    requests.push(route.request().url())
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({
      title: route.request().url().includes('youtube.com') ? 'Non vivo più senza te' : 'Never Gonna Give You Up',
      html: '<script>window.injected = true</script>',
    }) })
  })
  await context.route('https://open.spotify.com/embed/**', route => route.fulfill({ contentType: 'text/html', body: 'Player' }))
  await openForm(page)
  await page.getByLabel('Collegamento musicale').fill(`https://youtu.be/${video}?si=tracking`)
  await expect(page.getByLabel('Titolo', { exact: true })).toHaveValue('Non vivo più senza te')
  const youtube = new URL(requests[0])
  expect(youtube.searchParams.get('url')).toBe(`https://www.youtube.com/watch?v=${video}`)
  expect(youtube.searchParams.get('format')).toBe('json')
  await page.getByLabel('Collegamento musicale').fill(`https://open.spotify.com/track/${song}?si=tracking`)
  await expect(page.getByLabel('Titolo', { exact: true })).toHaveValue('Never Gonna Give You Up')
  expect(new URL(requests[1]).searchParams.get('url')).toBe(`https://open.spotify.com/track/${song}`)
  await page.getByLabel('Titolo', { exact: true }).fill('Titolo personale')
  await page.getByRole('button', { name: 'Aggiungi alla biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'Titolo personale' })).toBeVisible()
  expect(await page.evaluate(() => 'injected' in window)).toBe(false)
})

test('does not overwrite a title edited while metadata is loading', async ({ context, page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let received!: () => void
  const request = new Promise<void>(resolve => { received = resolve })
  await context.route('https://www.youtube.com/oembed?**', async route => {
    received()
    await held
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ title: 'Automatic title' }) })
  })
  await openForm(page)
  await page.getByLabel('Collegamento musicale').fill(`https://youtu.be/${video}`)
  await request
  await page.getByLabel('Titolo', { exact: true }).fill('Il mio titolo')
  release()
  await expect(page.getByText('Il titolo viene proposto dal servizio quando disponibile. Puoi modificarlo.')).toBeVisible()
  await expect(page.getByLabel('Titolo', { exact: true })).toHaveValue('Il mio titolo')
})

test('falls back to manual entry for missing, invalid or oversized metadata', async ({ context, page }) => {
  const replies = [
    { status: 404, body: '{}' },
    { status: 200, body: JSON.stringify({ title: 123 }) },
    { status: 200, body: JSON.stringify({ title: 'x'.repeat(70 * 1024) }) },
  ]
  await context.route('https://www.youtube.com/oembed?**', route => route.fulfill({
    contentType: 'application/json', ...replies.shift()!,
  }))
  await context.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Player' }))
  await openForm(page)
  for (const id of [video, 'M7lc1UVf-VE', 'aaaaaaaaaaa']) {
    await page.getByLabel('Collegamento musicale').fill(`https://youtu.be/${id}`)
    await expect(page.getByText('Titolo non disponibile. Inseriscilo manualmente.')).toBeVisible()
    await expect(page.getByLabel('Titolo', { exact: true })).toHaveValue('')
  }
  await page.getByLabel('Titolo', { exact: true }).fill('Titolo manuale')
  await page.getByRole('button', { name: 'Aggiungi alla biblioteca' }).click()
  await expect(page.getByRole('heading', { name: 'Titolo manuale' })).toBeVisible()
})

test('cancels stale lookups when the link changes', async ({ context, page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  let received!: () => void
  const request = new Promise<void>(resolve => { received = resolve })
  await context.route('https://www.youtube.com/oembed?**', async route => {
    received()
    await held
    await route.fulfill({ contentType: 'application/json', body: '{"title":"Old title"}' }).catch(() => undefined)
  })
  await context.route('https://open.spotify.com/oembed?**', route => route.fulfill({ contentType: 'application/json', body: '{"title":"New title"}' }))
  await openForm(page)
  await page.getByLabel('Collegamento musicale').fill(`https://youtu.be/${video}`)
  await request
  const aborted = page.waitForEvent('requestfailed', { predicate: req => req.url().startsWith('https://www.youtube.com/oembed?') })
  await page.getByLabel('Collegamento musicale').fill(`https://open.spotify.com/track/${song}`)
  await aborted
  release()
  await expect(page.getByLabel('Titolo', { exact: true })).toHaveValue('New title')
})

test.describe('tablet player', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 1032, height: 1376 } })
  test('delivers taps to the embedded player and requests inline playback', async ({ context, page }) => {
    await context.route('https://www.youtube-nocookie.com/**', route => route.fulfill({
      contentType: 'text/html', body: '<button style="width:100%;height:100px" onclick="this.textContent=\'Playing\'">Play</button>',
    }))
    await openForm(page)
    await page.getByLabel('Titolo', { exact: true }).fill('Touch test')
    await page.getByLabel('Collegamento musicale').fill(`https://youtu.be/${video}`)
    await page.getByRole('button', { name: 'Aggiungi alla biblioteca' }).click()
    await expect(page.getByTitle('Player YouTube')).toHaveAttribute('src', new RegExp(`${video}.*playsinline=1`))
    await page.frameLocator('iframe').getByRole('button', { name: 'Play', exact: true }).tap()
    await expect(page.frameLocator('iframe').getByRole('button', { name: 'Playing' })).toBeVisible()
  })
})
