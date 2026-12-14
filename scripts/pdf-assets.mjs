import { cp, mkdir } from 'node:fs/promises'

const library = new URL('../node_modules/pdfjs-dist/', import.meta.url)
const destination = new URL('../public/pdfjs/', import.meta.url)

await mkdir(destination, { recursive: true })
for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(new URL(directory, library), new URL(directory, destination), { recursive: true })
}
