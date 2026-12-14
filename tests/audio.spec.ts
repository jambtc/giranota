import { expect, test } from '@playwright/test'
import { writeMidi, type MidiData } from 'midi-file'

declare global {
  interface Window {
    testAudioContexts: AudioContext[]
    testMasterGain: GainNode | undefined
    testAnalyser: AnalyserNode | undefined
  }
}

test('plays audible MIDI, pauses, seeks, reopens offline and releases audio on home', async ({ context, page }) => {
  test.setTimeout(120_000)
  await context.addInitScript(() => {
    const NativeContext = window.AudioContext
    window.testAudioContexts = []
    window.AudioContext = class extends NativeContext {
      constructor(options?: AudioContextOptions) {
        super(options)
        window.testAudioContexts.push(this)
      }
      createGain() {
        const gain = super.createGain()
        window.testMasterGain ??= gain
        return gain
      }
    }
  })
  const midi: MidiData = {
    header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
    tracks: [[
      { deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: 500000 },
      { deltaTime: 0, type: 'programChange', channel: 0, programNumber: 0 },
      { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 100 },
      { deltaTime: 480, meta: true, type: 'lyrics', text: '\rFirst line' },
      { deltaTime: 2400, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 },
      { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 67, velocity: 100 },
      { deltaTime: 0, meta: true, type: 'lyrics', text: '\rSecond line' },
      { deltaTime: 4800, type: 'noteOff', channel: 0, noteNumber: 67, velocity: 0 },
      { deltaTime: 0, meta: true, type: 'endOfTrack' },
    ]],
  }

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({
    name: 'Audio study.mid', mimeType: 'audio/midi',
    buffer: Buffer.concat([Buffer.from(writeMidi(midi)), Buffer.from([0])]),
  })
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible({ timeout: 45_000 })
  await page.evaluate(() => {
    const gain = window.testMasterGain!
    window.testAnalyser = gain.context.createAnalyser()
    gain.connect(window.testAnalyser)
  })
  const amplitude = () => page.evaluate(() => {
    const analyser = window.testAnalyser!
    const samples = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(samples)
    return Math.max(...samples.map(Math.abs))
  })
  await expect.poll(amplitude).toBeGreaterThan(0.001)
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveText('First line')
  await page.getByRole('button', { name: 'Pausa brano' }).click()
  await expect.poll(() => page.evaluate(() => window.testAudioContexts[0].state)).toBe('suspended')
  const paused = await page.getByLabel('Posizione nel brano').inputValue()
  await page.waitForTimeout(300)
  expect(await page.getByLabel('Posizione nel brano').inputValue()).toBe(paused)

  await page.getByLabel('Posizione nel brano').fill('4')
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveText('Second line')
  await expect.poll(amplitude).toBeGreaterThan(0.001)
  const slider = page.getByLabel('Posizione nel brano')
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + box.width * .5, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .12, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveText('First line')
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1.5)
  await slider.fill('4')
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveText('Second line')
  await expect.poll(amplitude).toBeGreaterThan(0.001)
  await page.getByText('Strumenti', { exact: true }).click()
  await page.getByLabel(/Canale 1/).uncheck()
  await expect.poll(amplitude).toBeLessThan(.0001)
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveText('Second line')
  await page.getByLabel(/Canale 1/).check()
  await page.getByLabel('Volume', { exact: true }).fill('30')
  await expect.poll(() => page.evaluate(() => window.testMasterGain!.gain.value)).toBeCloseTo(0.3)
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeVisible({ timeout: 10_000 })

  await expect(page.getByText('Pronto offline')).toBeVisible({ timeout: 60_000 })
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Audio study', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeEnabled()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await expect.poll(() => page.evaluate(() => window.testAudioContexts.every(audio => audio.state === 'closed'))).toBe(true)
})

test('offers silent lyrics after an audio loading failure', async ({ context, page }) => {
  await context.route('**/audio/generaluser-gs.part*.sf2', route => route.abort())
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles('tests/fixtures/lyrics-study.mid')
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('alert')).toContainText('Impossibile avviare l’audio')
  await expect(page.getByRole('button', { name: 'Avvia brano' })).toBeEnabled()
  await page.getByLabel('Riproduci audio').uncheck()
  await page.getByRole('button', { name: 'Avvia brano' }).click()
  await expect(page.getByRole('button', { name: 'Pausa brano' })).toBeVisible()
  await expect(page.locator('.lyric-line[aria-current=true]')).toHaveCount(1)
})
