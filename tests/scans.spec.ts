import { expect, test } from '@playwright/test'
import { deflateSync } from 'node:zlib'
import { closeSync, ftruncateSync, openSync, writeSync } from 'node:fs'

// Original fixture: a one-bit scan of black bands on white, without music content.
function scannedPdf(width: number, height: number, blankCover = false) {
  const row = width / 8
  const pixels = Buffer.alloc(row * height, 255)
  for (let y = 500; y < height; y += 600) pixels.fill(0, y * row, Math.min(height, y + 40) * row)
  const image = deflateSync(pixels)
  const commands = Buffer.from('q 595 0 0 842 0 0 cm /Scan Do Q')
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(blankCover ? '<< /Type /Pages /Kids [6 0 R 3 0 R] /Count 2 >>' : '<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>'),
    Buffer.concat([Buffer.from(`<< /Length ${commands.length} >>\nstream\n`), commands, Buffer.from('\nendstream')]),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from('\nendstream')]),
  ]
  if (blankCover) objects.push(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> >>'))
  const parts = [Buffer.from('%PDF-1.3\n')]
  const offsets = [0]
  let length = parts[0].length
  for (const [index, object] of objects.entries()) {
    offsets.push(length)
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')])
    parts.push(part)
    length += part.length
  }
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`))
  return Buffer.concat(parts)
}

test('renders a scan above 32 megapixels with visible content and a bounded canvas', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({
    name: 'High resolution scan.pdf', mimeType: 'application/pdf', buffer: scannedPdf(5000, 6600),
  })
  const canvas = page.getByRole('img', { name: 'Pagina 1 di 1' })
  await expect(canvas).toBeVisible()
  const result = await canvas.evaluate(element => {
    const canvas = element as HTMLCanvasElement
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let dark = 0
    let samples = 0
    for (let i = 0; i < data.length; i += 64) { if (data[i] < 128) dark++; samples++ }
    return { pixels: canvas.width * canvas.height, ink: dark / samples }
  })
  expect(result.pixels).toBeLessThanOrEqual(4_000_000)
  expect(result.ink).toBeGreaterThan(0.02)
})

test('rejects a PDF larger than the upload limit before decoding images', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  const path = testInfo.outputPath('Oversized scan.pdf')
  const file = openSync(path, 'w')
  try { writeSync(file, '%PDF-1.3\n'); ftruncateSync(file, 50 * 1024 * 1024 + 1) } finally { closeSync(file) }
  await page.locator('#import-files').setInputFiles(path)
  await expect(page.getByRole('alert')).toHaveText('Scegli un file PDF fino a 50 MB.')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 1' })).toHaveCount(0)
})

test('blocks an unviewable scan before saving it and keeps the existing score', async ({ page }) => {
  await page.goto('/')
  await page.locator('#import-files').setInputFiles('public/demo/marea.pdf')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.locator('#import-files').setInputFiles({
    name: 'Unsupported scan.pdf', mimeType: 'application/pdf', buffer: scannedPdf(5000, 8200),
  })
  await expect(page.getByRole('alert')).toContainText('Questo PDF non contiene pagine visualizzabili.')
  await expect(page.getByRole('alert')).toContainText('A4 a 300 dpi in scala di grigi')
  await expect(page.getByRole('img', { name: 'Pagina 1 di 3' })).toBeVisible()
  await page.getByRole('button', { name: 'Home GiraNota' }).click()
  await page.getByRole('button', { name: 'Brani', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).not.toContainText('Unsupported scan.pdf')
})

test('explains skipped PDFs during a multiple-file import', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles([
    { name: 'Supported.pdf', mimeType: 'application/pdf', buffer: scannedPdf(5000, 6600) },
    { name: 'Unsupported.pdf', mimeType: 'application/pdf', buffer: scannedPdf(5000, 8200) },
  ])
  await expect(page.getByRole('status').filter({ hasText: '1 brani importati, 1 file ignorati.' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('Alcuni PDF sono stati ignorati perché non visualizzabili.')
})

test('allows an intentionally blank cover when a later page has visible content', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Importa musica' })).toBeEnabled()
  await page.locator('#import-files').setInputFiles({
    name: 'Blank cover.pdf', mimeType: 'application/pdf', buffer: scannedPdf(512, 660, true),
  })
  await expect(page.getByRole('img', { name: 'Pagina 1 di 2' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('img', { name: 'Pagina 2 di 2' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
