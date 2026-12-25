import { createHash } from 'node:crypto'
import { zipSync, type Zippable } from 'fflate'

export function sha(buffer: Uint8Array) {
  return createHash('sha256').update(buffer).digest('hex')
}

// Many small link entries keep the archive light while exercising the song limits.
export function linkBackup(count: number, setlists: { id: string; name: string; scoreIds: string[] }[] = []) {
  const link = new TextEncoder().encode('GNLINK1\nhttps://www.youtube.com/watch?v=M7lc1UVf-VE')
  const hash = sha(link)
  const files: Zippable = {}
  const scores = Array.from({ length: count }, (_, index) => {
    const file = `files/${index}.giranota-link`
    files[file] = [link, { level: 0 }]
    return { id: 'link-' + index, type: 'link', name: 'Video ' + index, performanceKey: '', notes: '', file, size: link.length, sha256: hash }
  })
  const manifest = { format: 'giranota-backup', version: 3, app: 'test', createdAt: '2026-12-25T00:00:00.000Z', scores, setlists }
  files['giranota-backup.json'] = [new TextEncoder().encode(JSON.stringify(manifest)), { level: 0 }]
  return Buffer.from(zipSync(files))
}
