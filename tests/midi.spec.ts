import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { writeMidi, type MidiData } from 'midi-file'
import { parseSong } from '../src/midi/timeline'

function fixture(format: 0 | 1 = 1): MidiData {
  const tempo = [
    { deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: 500000 },
    { deltaTime: 960, meta: true, type: 'setTempo', microsecondsPerBeat: 1000000 },
    { deltaTime: 960, meta: true, type: 'endOfTrack' },
  ] as MidiData['tracks'][number]
  const lyrics = [
    { deltaTime: 480, meta: true, type: 'lyrics', text: '\rFirst line' },
    { deltaTime: 960, meta: true, type: 'lyrics', text: '\rSecond line' },
    { deltaTime: 480, meta: true, type: 'endOfTrack' },
  ] as MidiData['tracks'][number]
  return format === 0
    ? { header: { format, numTracks: 1, ticksPerBeat: 480 }, tracks: [lyrics] }
    : { header: { format, numTracks: 2, ticksPerBeat: 480 }, tracks: [tempo, lyrics] }
}

test('computes lyric times across a tempo change and handles KAR lines', () => {
  const song = parseSong(new Uint8Array(writeMidi(fixture())))
  expect(song.lines).toEqual([{ time: 0.5, text: 'First line' }, { time: 2, text: 'Second line' }])
  expect(song.duration).toBe(3)

  const midi = fixture(0)
  midi.tracks[0] = [
    { deltaTime: 0, meta: true, type: 'text', text: '@KMIDI KARAOKE FILE' },
    { deltaTime: 0, meta: true, type: 'text', text: '@TTitle' },
    { deltaTime: 480, meta: true, type: 'text', text: '\\Ciao ' },
    { deltaTime: 480, meta: true, type: 'text', text: 'mondo' },
    { deltaTime: 480, meta: true, type: 'text', text: '/Seconda riga' },
    { deltaTime: 480, meta: true, type: 'endOfTrack' },
  ]
  expect(parseSong(new Uint8Array(writeMidi(midi))).lines).toEqual([
    { time: 0.5, text: 'Ciao mondo' }, { time: 1.5, text: 'Seconda riga' },
  ])
})

test('rejects truncated MIDI, unsupported time division and excessive tracks', () => {
  const data = new Uint8Array(writeMidi(fixture()))
  expect(() => parseSong(data.slice(0, -1))).toThrow('badMidi')
  const smpte = data.slice()
  smpte[12] = 0xe7
  expect(() => parseSong(smpte)).toThrow('unsupportedMidi')
  const excessive = data.slice()
  excessive[11] = 65
  expect(() => parseSong(excessive)).toThrow('badMidi')
})

test('accepts one trailing zero after complete tracks and rejects other extra or missing bytes', () => {
  const clean = new Uint8Array(writeMidi(fixture()))
  const append = (...suffix: number[]) => new Uint8Array([...clean, ...suffix])
  expect(parseSong(append(0))).toEqual(parseSong(clean))
  for (const suffix of [[1], [255], [0, 0], [0, 1], [0x4d, 0x54, 0x72, 0x6b]]) {
    expect(() => parseSong(append(...suffix))).toThrow('badMidi')
  }
  const truncated = new Uint8Array([...clean.subarray(0, clean.length - 2), 0])
  expect(() => parseSong(truncated)).toThrow('badMidi')
})

test('separates whole-line lyrics prefixed with < without changing syllables or literal signs', () => {
  const midi = fixture(0)
  midi.tracks[0] = [
    { deltaTime: 480, meta: true, type: 'lyrics', text: '<First whole line' },
    { deltaTime: 960, meta: true, type: 'lyrics', text: '<Second < whole line' },
    { deltaTime: 480, meta: true, type: 'endOfTrack' },
  ]
  expect(parseSong(new Uint8Array(writeMidi(midi))).lines).toEqual([
    { time: 0.5, text: 'First whole line' }, { time: 1.5, text: 'Second < whole line' },
  ])
  midi.tracks[0][0] = { deltaTime: 480, meta: true, type: 'lyrics', text: '3 < 4 ' }
  midi.tracks[0][1] = { deltaTime: 960, meta: true, type: 'lyrics', text: 'is true' }
  expect(parseSong(new Uint8Array(writeMidi(midi))).lines).toEqual([{ time: 0.5, text: '3 < 4 is true' }])
})

test('reads an initial key signature and leaves missing, conflicting or invalid signatures unset', () => {
  const song = (events: MidiData['tracks'][number]) => {
    const data = fixture(0)
    data.tracks[0].unshift(...events)
    return parseSong(new Uint8Array(writeMidi(data)))
  }
  for (const scale of [0, 1]) for (let key = -7; key <= 7; key++) {
    expect(song([{ deltaTime: 0, meta: true, type: 'keySignature', key, scale }]).keySignature).toEqual({ key, scale })
  }
  expect(song([]).keySignature).toBeUndefined()
  for (const [key, scale] of [[8, 0], [0, 2]]) {
    expect(song([{ deltaTime: 0, meta: true, type: 'keySignature', key, scale }]).keySignature).toBeUndefined()
  }
  expect(song([
    { deltaTime: 0, meta: true, type: 'keySignature', key: 0, scale: 0 },
    { deltaTime: 0, meta: true, type: 'keySignature', key: 2, scale: 0 },
  ]).keySignature).toBeUndefined()
  expect(song([{ deltaTime: 1, meta: true, type: 'keySignature', key: 2, scale: 0 }]).keySignature).toBeUndefined()
})

test('starts, pauses, seeks and reopens synchronized lyrics offline', async ({ context, page }) => {
  test.setTimeout(90_000)
  await page.clock.install()
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({
    name: 'Studio del testo', mimeType: 'audio/midi',
    buffer: readFileSync(new URL('./fixtures/lyrics-study.mid', import.meta.url)),
  })
  const lyrics = page.getByRole('region', { name: 'Testo sincronizzato' })
  await expect(lyrics).toBeVisible()
  await expect(lyrics.locator('[aria-current=true]')).toHaveCount(0)
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('status', { name: 'Il testo entra tra 1 s' })).toHaveText('1')
  await page.clock.runFor(1200)
  await expect(lyrics.locator('[aria-current=true]')).toHaveText('Il mattino si risveglia')
  await expect(page.getByRole('status', { name: /^Il testo entra tra/ })).toHaveCount(0)
  await page.clock.runFor(2000)
  await expect(lyrics.locator('[aria-current=true]')).toHaveText('Una voce prende il volo')
  await page.getByRole('button', { name: 'Pausa brano' }).click()
  await page.clock.runFor(3000)
  await expect(lyrics.locator('[aria-current=true]')).toHaveText('Una voce prende il volo')
  await page.getByLabel('Posizione nel brano').fill('7')
  await expect(lyrics.locator('[aria-current=true]')).toHaveText('La canzone vive qui')
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await page.getByLabel('Posizione nel brano').fill('1')
  await page.clock.runFor(2100)
  await expect(lyrics.locator('[aria-current=true]')).toHaveText('Una voce prende il volo')
  await page.getByLabel('Posizione nel brano').fill('7')
  await page.clock.runFor(2200)
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeVisible()
  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Testo sincronizzato' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Studio del testo', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Testo sincronizzato' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Studio del testo', exact: true })).toBeVisible()
})

test('opens instrumental MIDI with an explicit missing lyrics message and rejects damaged MIDI', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  const midi = fixture()
  midi.tracks[1] = [{ deltaTime: 1920, meta: true, type: 'endOfTrack' }]
  await page.locator('#import-files').setInputFiles({
    name: 'Instrumental.mid', mimeType: 'audio/midi', buffer: Buffer.from(writeMidi(midi)),
  })
  await expect(page.getByText('Questo file MIDI non contiene testo sincronizzato.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeEnabled()
  await page.getByLabel('Riproduci audio').uncheck()
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeDisabled()
  await page.locator('#import-files').setInputFiles({
    name: 'Broken.mid', mimeType: 'audio/midi', buffer: Buffer.from('MThd-invalid'),
  })
  await expect(page.getByRole('alert')).toHaveText('Scegli un file MIDI o KAR valido fino a 2 MB.')
  await expect(page.getByRole('heading', { name: 'Instrumental.mid' })).toBeVisible()
})

test('keeps lyric wrapping and line dimensions unchanged when highlighted', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({
    name: 'Studio del testo', mimeType: 'audio/midi',
    buffer: readFileSync(new URL('./fixtures/lyrics-study.mid', import.meta.url)),
  })
  const line = page.getByText('Segui il tempo del tuo canto', { exact: true })
  for (const width of [820, 768, 390]) {
    await page.setViewportSize({ width, height: 1180 })
    await page.getByLabel('Posizione nel brano').fill('0')
    const measure = () => line.evaluate(element => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const bounds = element.getBoundingClientRect()
      return {
        width: bounds.width,
        height: bounds.height,
        fragments: Array.from(range.getClientRects()).map(rect => ({ width: rect.width, height: rect.height })),
      }
    })
    const before = await measure()
    await page.getByLabel('Posizione nel brano').fill('5')
    await expect(line).toHaveAttribute('aria-current', 'true')
    expect(await measure()).toEqual(before)
  }
})

test('pulses successive intro numbers without moving lyrics and hides on pause', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  const midi = fixture(0)
  midi.tracks[0][0].deltaTime = 4800
  await page.locator('#import-files').setInputFiles({
    name: 'Intro.mid', mimeType: 'audio/midi', buffer: Buffer.from(writeMidi(midi)),
  })
  const line = page.getByText('First line', { exact: true })
  const before = await line.boundingBox()
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  const countdown = page.getByRole('status', { name: /^Il testo entra tra/ })
  await expect(countdown).toHaveText('5')
  expect(await line.boundingBox()).toEqual(before)
  await expect(countdown.locator('span')).toHaveCSS('animation-name', 'countdown-pulse')
  await page.clock.runFor(1100)
  await expect(countdown).toHaveText('4')
  await page.getByRole('button', { name: 'Pausa brano' }).click()
  await expect(countdown).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(countdown.locator('span')).toHaveCSS('animation-name', 'none')
  await page.clock.runFor(4000)
  await expect(countdown).toHaveCount(0)
  await expect(line).toHaveAttribute('aria-current', 'true')
})

test('KAR tempo scales lyrics and countdown and resets to the original BPM', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({
    name: 'Tempo.kar', mimeType: 'audio/midi', buffer: Buffer.from(writeMidi(fixture())),
  })
  const bpm = page.getByLabel('BPM iniziali')
  await expect(bpm).toHaveValue('120')
  await bpm.fill('60')
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('status', { name: 'Il testo entra tra 1 s' })).toBeVisible()
  await page.clock.runFor(2500)
  await expect(page.locator('[aria-current=true]')).toHaveText('First line')
  await page.clock.runFor(1700)
  await expect(page.locator('[aria-current=true]')).toHaveText('Second line')
  await page.getByRole('button', { name: 'Ripristina tempo' }).click()
  await expect(bpm).toHaveValue('120')
})
