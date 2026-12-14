// CC64 belongs to the instrument, including all its voices and staves.
type Mark = { tick: number; channel: number; values: number[]; explicit: boolean }

export function pedalMark(node: Element, channel: number, quarter: number, divisions: number, ppq: number): Mark | undefined {
  const sound = node.tagName === 'sound' ? node : node.querySelector(':scope > sound')
  const damper = sound?.getAttribute('damper-pedal')?.trim()
  const explicit = damper !== undefined
  let values: number[]
  if (explicit) {
    const percent = damper === 'yes' ? 100 : damper === 'no' ? 0 : Number(damper)
    if (!damper || !Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error('badMxl')
    values = [Math.round(percent * 127 / 100)]
  } else {
    const type = node.querySelector(':scope > direction-type > pedal')?.getAttribute('type')
    if (type === 'start') values = [127]
    else if (type === 'stop') values = [0]
    else if (type === 'change') values = [0, 127]
    else return // continue, discontinue and resume affect engraving only.
  }
  const offset = node.querySelector(':scope > offset')
  const soundOffset = sound?.querySelector(':scope > offset')
  const useOffset = offset?.getAttribute('sound') === 'yes'
  const shift = Number(soundOffset?.textContent ?? (useOffset ? offset?.textContent : 0))
  const tick = Math.round((quarter + shift / divisions) * ppq)
  if (!Number.isSafeInteger(tick) || channel < 0 || channel > 7) throw new Error('badMxl')
  return { tick, channel, values, explicit }
}

export function pedalTimeline() {
  const measures = new Map<number, Mark[]>()
  const state = new Map<number, number>()
  const entries = new Map<number, Map<number, number>>()
  let previous = -1
  let previousStart = -1
  let count = 0

  function add(measure: number, mark: Mark) {
    if (!measures.has(measure)) measures.set(measure, [])
    measures.get(measure)!.push(mark)
  }

  type Emit = (tick: number, channel: number, value: number) => void
  function set(tick: number, channel: number, value: number, emit: Emit) {
    if ((state.get(channel) ?? 0) === value) return
    state.set(channel, value)
    emit(tick, channel, value)
  }

  function play(measure: number, start: number, end: number, emit: Emit) {
    if (!measures.size || (previous === measure && previousStart === start)) return
    // Restore the state on entry when OSMD jumps back, including a one-bar repeat.
    const entry = entries.get(measure)
    if (!entry) entries.set(measure, new Map(state))
    else if (measure <= previous) {
      for (const channel of state.keys()) set(start, channel, entry.get(channel) ?? 0, emit)
    }
    previous = measure
    previousStart = start
    const marks = measures.get(measure)
    if (!marks) return
    count += marks.length
    if (count > 60_000) throw new Error('badMxl')
    // Stable ordering retains a release followed by a press on a barline.
    if (!entry) marks.sort((a, b) => a.tick - b.tick || a.channel - b.channel || Number(b.explicit) - Number(a.explicit))
    let last: Mark | undefined
    for (const mark of marks) {
      if (last?.tick === mark.tick && last.channel === mark.channel) {
        if (last.explicit && !mark.explicit) continue
        if (last.values.length === 2 && mark.values.length === 2) continue
      }
      last = mark
      const tick = Math.min(end, Math.max(start, start + mark.tick))
      for (const value of mark.values) set(tick, mark.channel, value, emit)
    }
  }

  function release(tick: number, emit: Emit) {
    for (const channel of state.keys()) set(tick, channel, 0, emit)
    return state.keys()
  }
  return { add, play, release }
}
