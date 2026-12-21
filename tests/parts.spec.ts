import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { writeMidi, type MidiData } from 'midi-file'
import { scoreXml } from './fixtures/mxl'

// Two instruments on channels 1 and 2, four quarter notes each.
function twoChannels(): MidiData {
  const notes = [0, 1].flatMap(channel => [
    { deltaTime: 0, type: 'programChange' as const, channel, programNumber: channel ? 40 : 0 },
    ...[60, 62, 64, 65].flatMap(noteNumber => [
      { deltaTime: 0, type: 'noteOn' as const, channel, noteNumber: noteNumber + channel * 12, velocity: 80 },
      { deltaTime: 480, type: 'noteOff' as const, channel, noteNumber: noteNumber + channel * 12, velocity: 0 },
    ]),
  ])
  return { header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
    tracks: [[{ deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: 500000 }, ...notes,
      { deltaTime: 0, meta: true, type: 'endOfTrack' }]] }
}

async function reopen(page: Page, title: string) {
  await page.reload()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: title, exact: true }).click()
  await page.locator('summary', { hasText: 'Strumenti' }).click()
}

test('hides the .xml extension of imported MusicXML titles in the library', async ({ page }) => {
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Etude.xml', mimeType: 'application/xml', buffer: Buffer.from(scoreXml(false, 2)) })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Etude', exact: true })).toBeVisible()
})

test('KAR remembers silenced instruments per song until they are switched back on', async ({ page }) => {
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({
    name: 'Parts.kar', mimeType: 'audio/midi', buffer: Buffer.from(writeMidi(twoChannels())),
  })
  await page.getByText('Strumenti', { exact: true }).click()
  await page.getByLabel(/Canale 2/).uncheck()
  await expect(page.locator('summary', { hasText: 'Strumenti' })).toHaveText('Strumenti · 1/2')
  await reopen(page, 'Parts')
  await expect(page.getByLabel(/Canale 1/)).toBeChecked()
  await expect(page.getByLabel(/Canale 2/)).not.toBeChecked()
  await page.getByLabel(/Canale 2/).check()
  await reopen(page, 'Parts')
  await expect(page.getByLabel(/Canale 2/)).toBeChecked()
  await expect(page.locator('summary', { hasText: 'Strumenti' })).toHaveText('Strumenti')
})

test('MusicXML shows part names, keeps the selection and restores it from a backup', async ({ page }) => {
  const xml = scoreXml(false, 3)
  const second = (part: string) => part.replaceAll('P1', 'P2').replaceAll('I1', 'I2')
    .replace('<midi-channel>1', '<midi-channel>2').replace('<part-name>Piano', '<part-name>Voce')
  const duet = xml.replace(/<score-part id[^]*?<\/score-part>/, part => part + second(part))
    .replace(/<part id[^]*?<\/part>/, part => part + second(part))
  await page.goto('/')
  await page.locator('#import-files').setInputFiles({ name: 'Duet.musicxml', mimeType: 'application/xml', buffer: Buffer.from(duet) })
  await expect(page.locator('.mxl-surface svg').first()).toBeVisible()
  await page.getByText('Strumenti', { exact: true }).click()
  await expect(page.getByLabel('Piano', { exact: true })).toBeChecked()
  await page.getByLabel('Voce', { exact: true }).uncheck()

  await reopen(page, 'Duet')
  await expect(page.getByLabel('Voce', { exact: true })).not.toBeChecked()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Backup', exact: true }).click()
  await page.getByRole('button', { name: 'Esporta backup' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Scarica backup' }).click()
  const file = await (await downloading).path()
  const manifest = JSON.parse(new TextDecoder().decode(unzipSync(readFileSync(file))['giranota-backup.json']))
  expect(manifest.scores.find((score: { type: string }) => score.type === 'mxl').muted).toEqual([1])

  await page.locator('#restore-backup').setInputFiles(file)
  await page.getByRole('button', { name: 'Sostituisci', exact: true }).click()
  await page.getByRole('button', { name: 'Conferma sostituzione', exact: true }).click()
  await expect(page.getByText(/^Ripristino completato:/)).toBeVisible()
  await page.getByRole('button', { name: /Indietro/ }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await page.getByRole('button', { name: 'Duet', exact: true }).click()
  await page.locator('summary', { hasText: 'Strumenti' }).click()
  await expect(page.getByLabel('Voce', { exact: true })).not.toBeChecked()
  await expect(page.getByLabel('Piano', { exact: true })).toBeChecked()
})
