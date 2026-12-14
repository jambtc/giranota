import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { t } from './messages'

export type PageArea = { width: number; height: number }

export function PdfPage({ pdf, number, visible, area }: {
  pdf: PDFDocumentProxy
  number: number
  visible: boolean
  area: PageArea
}) {
  const surface = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    if (!area.width || !area.height) return

    let cancelled = false
    let render: RenderTask | undefined

    async function draw() {
      const page = await pdf.getPage(number)
      if (cancelled) return

      const natural = page.getViewport({ scale: 1 })
      const scale = Math.min(area.width / natural.width, area.height / natural.height)
      const viewport = page.getViewport({ scale })
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(4_000_000 / (viewport.width * viewport.height)),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio))
      canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio))
      canvas.style.width = `${viewport.width}px`
      canvas.style.height = `${viewport.height}px`
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', t('page', { current: number, total: pdf.numPages }))

      render = page.render({
        canvas,
        viewport,
        transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0],
      })
      await render.promise
      if (cancelled) return

      surface.current?.replaceChildren(canvas)
      setStatus('ready')
    }

    void draw().catch(() => {
      if (!cancelled) setStatus('error')
    })

    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [pdf, number, area])

  return (
    <div className="pdf-page" data-visible={visible} aria-hidden={!visible}>
      {status !== 'ready' && (
        <p className="page-status" role={status === 'error' && visible ? 'alert' : undefined}>
          {t(status === 'error' ? 'renderError' : 'rendering')}
        </p>
      )}
      <div className="pdf-surface" ref={surface} hidden={status === 'error'} />
    </div>
  )
}
