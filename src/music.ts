import type { KeySignature } from './midi/timeline'
import { language, t } from './messages'

export function keySignatureLabel(signature?: KeySignature) {
  if (!signature) return ''
  const major = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯']
  const minor = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯']
  const names: Record<string, string> = { A: 'La', B: 'Si', C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol' }
  const note = (signature.scale === 0 ? major : minor)[signature.key + 7]
  if (!note) return ''
  return t(signature.scale === 0 ? 'majorKey' : 'minorKey', {
    note: language === 'it' ? names[note[0]] + note.slice(1) : note,
  })
}
