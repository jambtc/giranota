import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { mxlFile, scoreXml } from './fixtures/mxl'
import { parseMidi } from 'midi-file'

test('keeps upper ledger notes visible when following a new system', async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 1376 })
  const xml = scoreXml(false, 36).replaceAll('<octave>4</octave>', '<octave>7</octave>')
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Upper ledger study.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer: mxlFile(xml) })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await page.getByLabel('Posizione nel brano').fill('40')
  await expect.poll(() => page.locator('.mxl-window').evaluate(element => element.scrollTop)).toBeGreaterThan(100)
  const visibleNotes = () => page.locator('.mxl-window').evaluate(element => {
    const windowArea = element.getBoundingClientRect()
    return Array.from(element.querySelectorAll('g.vf-stavenote')).map(note => note.getBoundingClientRect())
      .filter(note => note.height > 0 && note.bottom > windowArea.top && note.top < windowArea.bottom)
      .map(note => note.top - windowArea.top)
  })
  const firstNoteTop = async () => { const notes = await visibleNotes(); return notes.length ? Math.min(...notes) : -Infinity }
  await expect.poll(firstNoteTop).toBeGreaterThanOrEqual(5)
  await page.getByLabel('Posizione nel brano').fill('60')
  await expect.poll(firstNoteTop).toBeGreaterThanOrEqual(5)
  await page.getByLabel('Posizione nel brano').fill('10')
  await expect.poll(firstNoteTop).toBeGreaterThanOrEqual(5)
})

test('renders MXL, follows measures across tempo changes, seeks and reopens offline', async ({ page, context }) => {
  test.setTimeout(90_000)
  await page.clock.install()
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Piano study.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer: mxlFile() })
  await expect(page.getByRole('heading', { name: 'Piano study.mxl' })).toBeVisible()
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await page.setViewportSize({ width: 290, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(290)
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(page.getByText('Battuta 1 di 12', { exact: true })).toBeVisible()
  await expect(page.getByText('Do maggiore', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Posizione nel brano')).toHaveAttribute('max', '26')
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await page.clock.runFor(4100)
  await expect(page.getByText('Battuta 2 di 12', { exact: true })).toBeVisible()
  await page.clock.runFor(2000)
  await expect(page.getByText('Battuta 3 di 12', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Pausa brano' }).click()
  await page.getByLabel('Posizione nel brano').fill('22')
  await expect(page.getByText('Battuta 11 di 12', { exact: true })).toBeVisible()
  await page.getByLabel('Posizione nel brano').fill('0')
  await expect(page.getByText('Battuta 1 di 12', { exact: true })).toBeVisible()
  await page.getByLabel('Righe visibili').selectOption('5')
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect(page.getByRole('group', { name: 'MXL', exact: true })).toContainText('1')
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Piano study', exact: true }).click()
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
})

test('uses playback order for a repeated MXL and restores it through backup version 3', async ({ page }) => {
  const original = mxlFile(scoreXml(true))
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Repeated study.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer: original })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await expect(page.getByLabel('Posizione nel brano')).toHaveAttribute('max', '52')
  await page.getByLabel('Posizione nel brano').fill('26')
  await expect(page.getByText('Battuta 1 di 12', { exact: true })).toBeVisible()
  await page.getByLabel('BPM iniziali').fill('45')
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  await page.getByRole('button', { name: 'Esporta backup' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Scarica backup' }).click()
  const file = await (await downloading).path()
  const archive = unzipSync(readFileSync(file))
  const manifest = JSON.parse(new TextDecoder().decode(archive['giranota-backup.json']))
  expect(manifest.version).toBe(3)
  expect(manifest.scores[0].type).toBe('mxl')
  expect(manifest.scores[0].bpm).toBe(45)
  expect(Buffer.from(archive[manifest.scores[0].file])).toEqual(original)
  await page.locator('#restore-backup').setInputFiles(file)
  await page.getByRole('button', { name: 'Sostituisci', exact: true }).click()
  await page.getByRole('button', { name: 'Conferma sostituzione', exact: true }).click()
  await expect(page.getByText(/^Ripristino completato:/)).toBeVisible()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Repeated study', exact: true }).click()
  await expect(page.getByLabel('BPM iniziali')).toHaveValue('45')
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
})

test('rejects unsafe, excessive or invalid MXL archives before saving', async ({ page }) => {
  await page.goto('/')
  await page.locator('#import-files').setInputFiles('public/demo/marea.pdf')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  for (const buffer of [Buffer.from('not a zip'), mxlFile('<broken>'), mxlFile(scoreXml(), '../score.musicxml'),
    mxlFile(scoreXml().replace('<work>', '<script>alert(1)</script><work>')),
    mxlFile(scoreXml().replace('<work>', '<image source="https://example.com/image.png"/><work>')),
    mxlFile('<!DOCTYPE score-partwise [<!ENTITY x "unsafe">]>' + scoreXml()),
    mxlFile(' '.repeat(8 * 1024 * 1024 + 1)),
  ]) {
    await page.locator('#import-files').setInputFiles({ name: 'Invalid.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer })
    await expect(page.getByRole('alert')).toContainText('Scegli un MXL valido')
    await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toContainText('marea')
})

test('plays audible MXL audio and releases the audio context on Home', async ({ page, context }) => {
  test.setTimeout(60_000)
  await context.addInitScript(() => {
    const Native = window.AudioContext
    window.testAudioContexts = []
    window.AudioContext = class extends Native {
      constructor(options?: AudioContextOptions) { super(options); window.testAudioContexts.push(this) }
      createGain() { const gain = super.createGain(); window.testMasterGain ??= gain; return gain }
    }
  })
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Audio study.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer: mxlFile() })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible({ timeout: 40_000 })
  await page.evaluate(() => {
    const gain = window.testMasterGain!
    window.testAnalyser = gain.context.createAnalyser()
    gain.connect(window.testAnalyser)
  })
  await expect.poll(() => page.evaluate(() => {
    const analyser = window.testAnalyser!
    const samples = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(samples)
    return Math.max(...samples.map(Math.abs))
  })).toBeGreaterThan(0.001)
  await page.getByRole('button', { name: 'Pausa brano' }).click()
  await page.getByLabel('Posizione nel brano').fill('4')
  await expect(page.getByText('Battuta 2 di 12', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect.poll(() => page.evaluate(() => window.testAudioContexts.every(audio => audio.state === 'closed'))).toBe(true)
})

test('preserves tied durations and instrument transposition in generated audio', async ({ page }) => {
  const xml = scoreXml().replace('</attributes>', '<transpose><chromatic>-2</chromatic></transpose></attributes>')
    .replace('<duration>1</duration><voice>1', '<duration>1</duration><tie type="start"/><voice>1')
    .replace('<step>D</step>', '<step>C</step>')
    .replace('<pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><voice>1', '<pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><tie type="stop"/><voice>1')
  const original = mxlFile(xml)
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Tied study.mxl', mimeType: 'application/vnd.recordare.musicxml', buffer: original })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  const binary = await page.evaluate(async data => {
    const url = performance.getEntriesByType('resource').find(entry => /\/assets\/mxl-[^/]+\.js$/.test(entry.name))!.name
    const { openMxl } = await import(url)
    const score = await openMxl(new Blob([new Uint8Array(data)]))
    return Array.from(new Uint8Array(score.midi.binary))
  }, Array.from(original))
  const track = parseMidi(new Uint8Array(binary)).tracks[0]
  let tick = 0
  const pitches: { time: number; type: string }[] = []
  for (const event of track) {
    tick += event.deltaTime
    if ((event.type === 'noteOn' || event.type === 'noteOff') && event.noteNumber === 58) pitches.push({ time: tick, type: event.type })
  }
  expect(pitches.slice(0, 2)).toEqual([{ time: 0, type: 'noteOn' }, { time: 960, type: 'noteOff' }])
})
