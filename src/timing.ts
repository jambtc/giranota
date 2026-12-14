export type PageTiming = { mode: 'uniform' | 'custom'; seconds: number; pages: number[] }

export const defaultPageTiming = (): PageTiming => ({ mode: 'uniform', seconds: 30, pages: [] })

export function validPageSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 600
}

export function parsePageTiming(value: unknown, pageCount?: number): PageTiming {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid page timing')
  const timing = value as Record<string, unknown>
  if ((timing.mode !== 'uniform' && timing.mode !== 'custom') || !validPageSeconds(timing.seconds) ||
    !Array.isArray(timing.pages) || timing.pages.length > 299 || !Array.from(timing.pages).every(validPageSeconds) ||
    (timing.mode === 'uniform' && timing.pages.length !== 0) ||
    (timing.mode === 'custom' && pageCount !== undefined && timing.pages.length !== pageCount - 1)) {
    throw new Error('Invalid page timing')
  }
  return { mode: timing.mode, seconds: timing.seconds, pages: [...timing.pages] }
}
