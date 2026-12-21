import { useEffect, useRef, useState } from 'react'
import type { OpenSheetMusicDisplay, MusicSystem } from 'opensheetmusicdisplay'
import type { MxlDocument } from './mxl'
import { MidiReader, type SongSettings } from './MidiReader'
import { t } from './messages'

function MxlView({ score, position }: { score: MxlDocument; position: number }) {
  const surface = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const renderer = useRef<OpenSheetMusicDisplay>(undefined)
  const systemBounds = useRef(new Map<MusicSystem, { top: number; bottom: number }>())
  const index = useRef(0)
  const [revision, setRevision] = useState(0)
  const [rows, setRows] = useState('4')
  const [error, setError] = useState(false)
  let low = 0
  let high = score.steps.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (score.steps[middle].time <= position) low = middle + 1
    else high = middle
  }
  const active = Math.max(0, low - 1)

  useEffect(() => {
    let disposed = false
    let observer: ResizeObserver | undefined
    let resize: number | undefined
    let display: OpenSheetMusicDisplay | undefined
    const host = surface.current!
    setError(false)
    async function draw() {
      const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay')
      if (disposed) return
      display = new OpenSheetMusicDisplay(host, { autoResize: false, backend: 'svg', drawTitle: false,
        drawSubtitle: false, drawComposer: false, drawPartNames: false, followCursor: false,
        cursorsOptions: [{ type: 3, color: '#80ad65', alpha: 0.3, follow: false }] })
      await display.load(score.xml)
      if (disposed) { display.clear(); return }
      renderer.current = display
      const render = () => {
        if (disposed || !display) return
        try {
          display.Zoom = 1
          display.render()
          const systems = display.GraphicSheet.MusicPages[0]?.MusicSystems
          if (systems?.length > 1) {
            const spacing = (systems[1].PositionAndShape.AbsolutePosition.y - systems[0].PositionAndShape.AbsolutePosition.y) * 10
            if (spacing > 0) {
              // Dense five-system layouts need headroom for fingerings and ledger lines.
              const height = viewport.current!.clientHeight
              const zoom = rows === '5' ? (height - 24) / (5.45 * spacing) : height / (4 * spacing)
              display.Zoom = Math.max(0.65, Math.min(2, zoom))
              display.render()
            }
          }
          display.cursor.reset()
          index.current = 0
          display.cursor.show()
          systemBounds.current.clear()
          const origin = host.getBoundingClientRect().top
          const scale = display.Zoom * 10
          for (const page of display.GraphicSheet.MusicPages) for (const system of page.MusicSystems) {
            const box = system.PositionAndShape
            let top = (box.AbsolutePosition.y + Math.min(box.BorderTop, box.BorderMarginTop)) * scale
            let bottom = (box.AbsolutePosition.y + Math.max(box.BorderBottom, box.BorderMarginBottom)) * scale
            // SVG bounds include ledger notes and stems that may exceed the layout skyline.
            for (const measure of system.GraphicalMeasures.flat()) {
              const ink = measure.getSVGGElement()?.getBoundingClientRect()
              if (ink?.height) { top = Math.min(top, ink.top - origin); bottom = Math.max(bottom, ink.bottom - origin) }
            }
            systemBounds.current.set(system, { top, bottom })
          }
          const last = [...systemBounds.current.values()].at(-1)
          // Leave enough trailing space to align the final systems without clipping the first visible one.
          host.style.paddingBottom = last ? `${Math.max(0, viewport.current!.clientHeight - (last.bottom - last.top)) + 24}px` : '0px'
          setRevision(value => value + 1)
        } catch { setError(true) }
      }
      render()
      let width = host.clientWidth
      let height = viewport.current!.clientHeight
      observer = new ResizeObserver(() => {
        if (host.clientWidth === width && viewport.current?.clientHeight === height) return
        width = host.clientWidth
        height = viewport.current!.clientHeight
        window.clearTimeout(resize)
        resize = window.setTimeout(render, 150)
      })
      observer.observe(viewport.current!)
    }
    void draw().catch(() => { if (!disposed) setError(true) })
    return () => {
      disposed = true
      window.clearTimeout(resize)
      observer?.disconnect()
      renderer.current = undefined
      systemBounds.current.clear()
      display?.clear()
      host.replaceChildren()
    }
  }, [score, rows])

  useEffect(() => {
    const display = renderer.current
    if (!display || !revision || error) return
    const cursor = display.cursor
    if (active < index.current) { cursor.reset(); index.current = 0 }
    while (index.current < active && !cursor.Iterator.EndReached) {
      cursor.Iterator.moveToNext()
      index.current++
    }
    cursor.update()
    const system = display.GraphicSheet.MeasureList[cursor.Iterator.CurrentMeasureIndex]?.[0]?.ParentMusicSystem
    if (!system || !surface.current || !viewport.current) return
    const bounds = systemBounds.current.get(system)
    if (!bounds) return
    const origin = surface.current.getBoundingClientRect().top
    // Include ledger notes, fingerings and other symbols above/below the staves.
    const top = origin + bounds.top
    const bottom = origin + bounds.bottom
    const windowArea = viewport.current.getBoundingClientRect()
    let target: number
    if (top < windowArea.top + 12 || bottom > windowArea.bottom - 12) {
      target = top
    } else {
      // Reflow or a seek can leave part of the preceding system at the top.
      const first = [...systemBounds.current.values()].find(box => origin + box.bottom > windowArea.top)
      if (!first || origin + first.top >= windowArea.top + 12) return
      target = bottom - (origin + first.top) + 24 <= windowArea.height ? origin + first.top : top
    }
    viewport.current.scrollTo({ top: viewport.current.scrollTop + target - windowArea.top - 12, behavior: 'instant' })
  }, [active, revision, error])

  return <div className="mxl-view">
    <div className="mxl-options">
      <select aria-label={t('visibleSystems')} value={rows} onChange={event => setRows(event.target.value)}>
        <option value="4">4</option><option value="5">5</option>
      </select>
      <output aria-live="off">{t('currentMeasure', { measure: score.steps[active]?.measure ?? 1, total: score.measures })}</output>
    </div>
    {error && <p className="notice" role="alert">{t('mxlRenderError')}</p>}
    <div className="mxl-window" ref={viewport} aria-label={t('mxlScore')}>
      {!revision && !error && <p role="status">{t('rendering')}</p>}
      <div className="mxl-surface" ref={surface} />
    </div>
  </div>
}

export function MxlReader({ score, settings }: { score: MxlDocument; settings: SongSettings }) {
  return <MidiReader song={score.midi} settings={settings} partNames={score.parts}
    renderScore={position => <MxlView score={score} position={position} />} />
}
