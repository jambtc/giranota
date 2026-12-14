import { test, expect, type Page } from '@playwright/test'
import { parseMidi } from 'midi-file'
import { mxlFile, scoreXml } from './fixtures/mxl'

const pedal = (type: string, extra = '') =>
  `<direction><direction-type><pedal type="${type}" line="yes"/></direction-type>${extra}</direction>`
const sound = (value: string) => `<sound damper-pedal="${value}"/>`
const insert = (xml: string, mark: string) => xml.replace('</attributes>', '</attributes>' + mark)

async function open(page: Page, xml: string) {
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Pedal.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
}

async function convert(page: Page, xml: string) {
  const { bytes, steps, duration } = await page.evaluate(async data => {
    const url = performance.getEntriesByType('resource').find(entry => /\/assets\/mxl-[^/]+\.js$/.test(entry.name))!.name
    const { openMxl } = await import(url)
    const { midi, steps } = await openMxl(new Blob([new Uint8Array(data)]))
    return { bytes: Array.from(new Uint8Array(midi.binary)), steps, duration: midi.duration }
  }, Array.from(mxlFile(xml)))
  let tick = 0
  const cc: number[][] = []
  for (const event of parseMidi(new Uint8Array(bytes)).tracks[0]) {
    tick += event.deltaTime
    if (event.type === 'controller' && event.controllerType === 64) cc.push([tick, event.channel, event.value])
  }
  return { cc, steps, duration }
}

test('resolves pedal changes, explicit sound, offsets and partial values without moving the cursor', async ({ page }) => {
  const xml = scoreXml(false, 3)
  await open(page, xml)
  const plain = await convert(page, xml)
  expect(plain.cc).toEqual([])
  const marked = insert(xml, pedal('start', sound('yes')) + pedal('start'))
    .replace('</note>', '</note>' + pedal('change') + pedal('change'))
    .replace('</backup>', '</backup>' + pedal('stop', '<offset sound="yes">2</offset>') +
      '<direction><offset sound="yes">1</offset><sound damper-pedal="25"><offset>2</offset></sound></direction>' +
      '<direction><offset sound="yes">3</offset><sound damper-pedal="50"/></direction>')
    .replace('</measure>', sound('no') + '</measure>')
  expect(await convert(page, marked)).toEqual({ ...plain, cc: [
    [0, 0, 127], [480, 0, 0], [480, 0, 127], [960, 0, 32], [1440, 0, 64], [1920, 0, 0],
  ] })
})

test('holds across staves, divisions and line breaks and releases unfinished pedals at end', async ({ page }) => {
  const xml = scoreXml(false, 3)
  await open(page, xml)
  const marked = xml.replace('</backup>', '</backup>' + pedal('start', '<staff>2</staff>'))
    .replace('<measure number="2">', '<measure number="2">' + pedal('continue') + pedal('discontinue'))
    .replace('<measure number="3">', '<measure number="3">' + pedal('resume') +
      '<attributes><divisions>2</divisions></attributes><forward><duration>1</duration></forward>' +
      pedal('stop') + '<backup><duration>1</duration></backup><attributes><divisions>1</divisions></attributes>')
  expect((await convert(page, marked)).cc).toEqual([[0, 0, 127], [4080, 0, 0]])
  const shifted = insert(xml, sound('yes')).replace('<backup>', pedal('stop', '<offset sound="yes">-1</offset>') + '<backup>')
  expect((await convert(page, shifted)).cc).toEqual([[0, 0, 127], [1440, 0, 0]])
  expect((await convert(page, insert(xml, sound('100')))).cc).toEqual([[0, 0, 127], [5760, 0, 0]])
})

test('expands repeat and restores incoming pedal state before replay', async ({ page }) => {
  const xml = scoreXml(true, 2)
  await open(page, xml)
  const marked = xml.replace('</note>', '</note>' + sound('yes'))
  expect((await convert(page, marked)).cc).toEqual([[480, 0, 127], [3840, 0, 0], [4320, 0, 127], [7680, 0, 0]])
})

test('routes both staves to the part containing the pedal', async ({ page }) => {
  const xml = scoreXml(false, 2)
  await open(page, xml)
  const second = (part: string) => part.replaceAll('P1', 'P2').replaceAll('I1', 'I2').replace('<midi-channel>1', '<midi-channel>2')
  const duet = xml.replace(/<score-part id[^]*?<\/score-part>/, part => part + second(part))
    .replace(/<part id[^]*?<\/part>/, part => part + second(insert(part, pedal('start', '<staff>2</staff>'))))
  expect((await convert(page, duet)).cc).toEqual([[0, 1, 127], [3840, 1, 0]])
})

test('SpessaSynth sustains after seek, clears on forward seek and releases on stop offline', async ({ context, page }) => {
  test.setTimeout(60_000)
  await context.addInitScript(() => {
    const Native = window.AudioContext
    window.AudioContext = class extends Native {
      createGain() {
        const gain = super.createGain()
        if (!window.testAnalyser) {
          window.testAnalyser = this.createAnalyser()
          window.testAnalyser.fftSize = 4096
          gain.connect(window.testAnalyser)
        }
        return gain
      }
    }
  })
  // Identical isolated notes at 5–6 and 9–10 seconds. Only the first has sustain.
  const xml = insert(scoreXml(false, 3), sound('yes')).replace('tempo="120"', 'tempo="60"')
    .replace('<measure number="3">', '<measure number="3">' + sound('no'))
    .replace(/<pitch>.*?<\/pitch>/g, pitch => pitch.includes('>D<') ? pitch : '<rest/>')
  await open(page, xml)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await context.setOffline(true)
  const position = page.getByLabel('Posizione nel brano')
  const play = page.getByRole('button', { name: 'Avvia brano' })
  const pause = page.getByRole('button', { name: 'Pausa brano' })
  const rmsAt = (time: number) => position.evaluate(async (slider: HTMLInputElement, time) => {
    const deadline = performance.now() + 5000
    const analyser = window.testAnalyser!
    const samples = new Float32Array(analyser.fftSize)
    while (slider.valueAsNumber < time) {
      if (performance.now() > deadline) throw new Error('Stopped at ' + slider.value + ' before ' + time)
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    analyser.getFloatTimeDomainData(samples)
    return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
  }, time)
  await position.fill('4.5')
  await play.click()
  await expect(pause).toBeVisible({ timeout: 30_000 })
  const sustained = await rmsAt(6.7)
  await position.fill('8.5')
  const dry = await rmsAt(10.7)
  await position.fill('4.5')
  const restored = await rmsAt(6.7)
  test.info().annotations.push({ type: 'RMS', description: JSON.stringify({ sustained, dry, restored }) })
  expect(Math.min(sustained, restored)).toBeGreaterThan(Math.max(0.0005, dry * 3))
  await pause.click()
  await expect.poll(() => page.evaluate(() => window.testAnalyser!.context.state)).toBe('suspended')
  await position.fill('11')
  await play.click()
  await expect(pause).toBeVisible()
  expect(await rmsAt(11.8)).toBeLessThan(sustained / 3)
  await expect(play).toBeVisible()
  await play.click()
  await expect(pause).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect.poll(() => page.evaluate(() => window.testAnalyser!.context.state)).toBe('closed')
})

test('BPM scales silent playback, tempo changes and seeks without moving the current measure', async ({ page }) => {
  await page.clock.install()
  await open(page, insert(scoreXml(false, 3), pedal('start')))
  const bpm = page.getByLabel('BPM iniziali')
  await expect(bpm).toHaveValue('60')
  await bpm.fill('30')
  await expect(page.locator('.midi-transport output')).toHaveText('0:00 / 0:16')
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await page.clock.fastForward(8500)
  await expect(page.getByText('Battuta 2 di 3', { exact: true })).toBeVisible()
  await page.getByLabel('Posizione nel brano').fill('12.5')
  await expect(page.getByText('Battuta 3 di 3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Ripristina tempo' }).click()
  await expect(bpm).toHaveValue('60')
  await expect(page.getByText('Battuta 3 di 3', { exact: true })).toBeVisible()
  await expect(page.locator('.midi-transport output')).toHaveText(/0:0[67] \/ 0:08/)
})

test('SpessaSynth changes BPM during playback without restarting the piece', async ({ page }) => {
  test.setTimeout(60_000)
  await open(page, insert(scoreXml(false, 12), sound('yes')))
  const bpm = page.getByLabel('BPM iniziali')
  const position = page.getByLabel('Posizione nel brano')
  await bpm.fill('30')
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible({ timeout: 30_000 })
  await position.fill('4')
  await expect(page.getByText('Battuta 1 di 12', { exact: true })).toBeVisible()
  await bpm.fill('120')
  await expect(page.locator('.midi-transport output')).toHaveText(/0:0[12] \/ 0:13/)
  await expect(page.getByText('Battuta 3 di 12', { exact: true })).toBeVisible({ timeout: 3500 })
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible()
})

test('saves tempo by song across reloads until reset, independently of the filename', async ({ page }) => {
  const xml = scoreXml(false, 3)
  const bpm = page.getByLabel('BPM iniziali')
  await open(page, xml)
  await bpm.fill('75')
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await open(page, scoreXml(false, 4))
  await expect(bpm).toHaveValue('60')
  await bpm.fill('90')
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await open(page, xml)
  await expect(bpm).toHaveValue('75')
  await page.getByRole('button', { name: 'Ripristina tempo' }).click()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await open(page, xml)
  await expect(bpm).toHaveValue('60')
  await expect(page.getByRole('button', { name: 'Ripristina tempo' })).toBeDisabled()
})
