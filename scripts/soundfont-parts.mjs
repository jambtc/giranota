import { readFile, writeFile } from 'node:fs/promises'

// Cloudflare Workers serves assets up to 25 MiB: the sound bank is published in two parts.
const source = new URL('../assets/audio/generaluser-gs.sf2', import.meta.url)
const limit = 24 * 1024 * 1024
const bank = await readFile(source)
const middle = Math.ceil(bank.length / 2)
const parts = [bank.subarray(0, middle), bank.subarray(middle)]

if (parts.some(part => part.length > limit)) throw new Error('Sound bank parts exceed the asset size limit')
for (const [index, part] of parts.entries()) {
  await writeFile(new URL(`../public/audio/generaluser-gs.part${index + 1}.sf2`, import.meta.url), part)
}
