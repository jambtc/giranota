import type { MidiEvent } from 'midi-file'
import type { KeySignature } from './timeline'

// Krumhansl-Kessler pitch-class profiles, starting at the tonic.
const profiles = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
]

export function analyze(events: (MidiEvent & { tick: number })[], ppq: number) {
  const programs = new Map<number, number>()
  const parts = new Map<number, Set<number>>()
  const starts = new Map<number, number>()
  const weights = Array<number>(12).fill(0)
  let last = -1
  let count = 0
  for (const event of events.sort((a, b) => a.tick - b.tick)) {
    if (event.type === 'programChange') programs.set(event.channel, event.programNumber)
    if (event.type !== 'noteOn' && event.type !== 'noteOff') continue
    const { channel, noteNumber: pitch, tick } = event
    const id = channel * 128 + pitch
    if (event.type === 'noteOn' && event.velocity > 0) {
      if (!parts.has(channel)) parts.set(channel, new Set())
      parts.get(channel)!.add(programs.get(channel) ?? 0)
      if (channel !== 9) starts.set(id, tick)
    } else {
      const start = starts.get(id)
      if (start === undefined) continue
      starts.delete(id)
      const weight = Math.max(.125, Math.min(4, (tick - start) / ppq)) * (pitch < 53 ? 1.5 : 1)
      weights[pitch % 12] += weight
      if (tick >= last) last = tick
      count++
    }
  }
  const channels = [...parts].sort(([a], [b]) => a - b).map(([channel, values]) => ({ channel, programs: [...values] }))
  let estimate: KeySignature | undefined
  if (count >= 8 && weights.filter(Boolean).length >= 3) {
    const total = weights.reduce((sum, value) => sum + value, 0)
    const endings = events.filter(event => event.tick === last && (event.type === 'noteOff' || event.type === 'noteOn' && !event.velocity) && event.channel !== 9)
    const bass = endings.reduce((low, event) => 'noteNumber' in event ? Math.min(low, event.noteNumber) : low, 128)
    const centered = weights.map(value => value / total - 1 / 12)
    const candidates = profiles.flatMap((profile, scale) => {
      const mean = profile.reduce((a, b) => a + b) / 12
      const norm = Math.hypot(...profile.map(value => value - mean)) * Math.hypot(...centered)
      return Array.from({ length: 12 }, (_, i) => {
        const key = i - 5
        const tonic = (key * 7 + 48 + scale * 9) % 12
        const correlation = centered.reduce((sum, value, note) =>
          sum + value * (profile[(note + 12 - tonic) % 12] - mean), 0) / norm
        return { key, scale, score: correlation + (bass < 128 && bass % 12 === tonic ? .18 : 0) }
      })
    }).sort((a, b) => b.score - a.score)
    const best = candidates[0]
    if (best.score >= .62 && best.score - candidates[1].score >= .09) estimate = { key: best.key, scale: best.scale }
  }
  return { channels, estimate }
}
