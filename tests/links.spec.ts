import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { musicLinkBlob, parseMusicLink, readMusicLink } from '../src/links'

const video = 'M7lc1UVf-VE'
const track = '4uLU6hMCjMI75M1A2tKUQC'

async function addLink(page: Page, name: string, url: string) {
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Importa musica' }).click()
  await page.getByRole('button', { name: 'Link YouTube / Spotify' }).click()
  await page.getByLabel('Titolo', { exact: true }).fill(name)
  await page.getByLabel('Collegamento musicale').fill(url)
  await page.getByRole('button', { name: 'Aggiungi alla biblioteca' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

test('normalizes supported links and rejects arbitrary hosts, credentials and unsafe schemes', async () => {
  for (const url of [
    `https://youtu.be/${video}?si=tracking`,
    `https://www.youtube.com/watch?v=${video}&list=ignored`,
    `https://www.youtube.com/shorts/${video}`,
    `https://music.youtube.com/watch?v=${video}`,
  ]) {
    expect(parseMusicLink(url)).toEqual({
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${video}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${video}`,
    })
  }
  expect(parseMusicLink(`https://open.spotify.com/intl-it/track/${track}?si=tracking`).embedUrl)
    .toBe(`https://open.spotify.com/embed/track/${track}`)
  for (const url of [
    'javascript:alert(1)', 'http://www.youtube.com/watch?v=' + video,
    'https://www.youtube.com.evil.example/watch?v=' + video,
    'https://attacker@www.youtube.com/watch?v=' + video,
    'https://open.spotify.com/track/../../bad', 'https://127.0.0.1/',
    'https://www.youtube.com/watch?v=<script>', 'https://spotify.link/short',
  ]) expect(() => parseMusicLink(url)).toThrow()
  const blob = musicLinkBlob(`https://youtu.be/${video}`)
  expect(await readMusicLink(blob)).toEqual(parseMusicLink(`https://youtu.be/${video}`))
  await expect(readMusicLink(new Blob(['GNLINK1\nhttps://evil.example/']))).rejects.toThrow()
})

test('adds YouTube and Spotify to the library and setlists and reopens link details offline', async ({ context, page }) => {
  test.setTimeout(90_000)
  await context.route('https://www.youtube-nocookie.com/embed/**', route =>
    route.fulfill({ contentType: 'text/html', body: '<p>YouTube embed loaded</p>' }))
  await context.route('https://open.spotify.com/embed/**', route =>
    route.fulfill({ contentType: 'text/html', body: '<p>Spotify embed loaded</p>' }))
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await addLink(page, 'Video study', `https://youtu.be/${video}?si=tracking`)
  await expect(page.frameLocator('iframe').getByText('YouTube embed loaded')).toBeVisible()
  await expect(page.getByTitle('Player YouTube')).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${video}?cc_load_policy=1&cc_lang_pref=it&playsinline=1`)
  await expect(page.getByTitle('Player YouTube')).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
  await expect(page.getByRole('button', { name: 'Schermo intero', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Apri su YouTube' })).toHaveAttribute('href', `https://www.youtube.com/watch?v=${video}`)

  await addLink(page, 'Spotify study', `https://open.spotify.com/track/${track}`)
  await expect(page.frameLocator('iframe').getByText('Spotify embed loaded')).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  const card = page.getByRole('article').filter({ hasText: 'Video study' })
  await card.getByRole('button', { name: 'Modifica dettagli' }).click()
  await page.getByLabel('Tonalità di esecuzione').fill('Sol')
  await page.getByLabel('Note di esecuzione').fill('Base per prova')
  await page.getByRole('button', { name: 'Salva', exact: true }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await page.getByLabel('Nome scaletta').fill('Online set')
  await page.getByRole('checkbox', { name: /Video study/ }).check()
  await page.getByRole('checkbox', { name: /Spotify study/ }).check()
  await page.getByRole('button', { name: 'Salva scaletta' }).click()
  await page.getByRole('group', { name: 'Online set' }).getByRole('button', { name: 'View' }).click()
  await page.getByRole('button', { name: 'Inizia scaletta' }).click()
  await expect(page.getByTitle('Player YouTube')).toBeVisible()
  await page.getByRole('button', { name: 'Brano successivo' }).click()
  await expect(page.getByTitle('Player Spotify')).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 60_000 }).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Spotify study', exact: true }).click()
  await expect(page.getByText('Il collegamento è salvato. Connettiti a Internet per riprodurlo.')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('article').filter({ hasText: 'Video study' }).getByRole('button', { name: 'Video study', exact: true }).click()
  await expect(page.getByText('Sol', { exact: true })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByTitle('Player YouTube')).toBeVisible()
})

test('backs up and restores online links with their setlist', async ({ context, page }) => {
  test.setTimeout(90_000)
  await context.route('https://www.youtube-nocookie.com/**', route => route.fulfill({ contentType: 'text/html', body: '<p>Player</p>' }))
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await addLink(page, 'Video backup', `https://www.youtube.com/watch?v=${video}`)
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('button', { name: 'Nuova scaletta' }).click()
  await page.getByLabel('Nome scaletta').fill('Backup set')
  await page.getByRole('checkbox', { name: 'Video backup' }).check()
  await page.getByRole('button', { name: 'Salva scaletta' }).click()
  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  const backup = page.getByRole('region', { name: 'Backup', exact: true })
  await backup.getByRole('button', { name: 'Esporta backup' }).click()
  const downloading = page.waitForEvent('download')
  await backup.getByRole('button', { name: 'Scarica backup' }).click()
  const download = await downloading
  const path = await download.path()
  const archive = unzipSync(readFileSync(path))
  const manifest = JSON.parse(new TextDecoder().decode(archive['giranota-backup.json']))
  expect(manifest.version).toBe(3)
  expect(manifest.scores[0].type).toBe('link')

  await page.getByRole('button', { name: /Indietro/ }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  const card = page.getByRole('article').filter({ hasText: 'Video backup' })
  await card.getByRole('button', { name: 'Rimuovi dal dispositivo' }).click()
  await card.getByRole('button', { name: 'Conferma rimozione' }).click()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  const setlist = page.getByRole('group', { name: 'Backup set' })
  await setlist.getByRole('button', { name: 'View' }).click()
  await setlist.getByRole('button', { name: 'Elimina scaletta' }).click()
  await setlist.getByRole('button', { name: 'Conferma rimozione' }).click()
  await expect(page.getByRole('heading', { name: 'Scalette', exact: true, level: 1 })).toBeVisible()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await expect(page.getByRole('button', { name: 'Prova lo spartito demo' })).toBeVisible()
  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  await page.locator('#restore-backup').setInputFiles(path)
  await backup.getByRole('button', { name: 'Unisci', exact: true }).click()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article').filter({ hasText: 'Video backup' })).toBeVisible()
  await page.getByRole('button', { name: 'Scalette', exact: true }).click()
  await page.getByRole('group', { name: 'Backup set' }).getByRole('button', { name: 'View' }).click()
  await page.getByRole('group', { name: 'Backup set' }).getByRole('button', { name: 'Video backup', exact: true }).click()
  await expect(page.getByTitle('Player YouTube')).toHaveAttribute('src', `https://www.youtube-nocookie.com/embed/${video}?cc_load_policy=1&cc_lang_pref=it&playsinline=1`)
})
