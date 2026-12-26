import { useEffect, useState, type ReactNode } from 'react'
import { t } from './messages'

const slides = [
  { format: 'PDF', caption: 'previewPdf', unit: 'pageUnit', count: 3, delay: 2200 },
  { format: 'MXL', caption: 'previewMxl', unit: 'barUnit', count: 4, delay: 1550 },
  { format: 'KAR', caption: 'previewKar', unit: 'lineUnit', count: 8, delay: 1120 },
] as const
const lines = t('demoLyrics').split('|')
// Bar lines of the first system in the 1200 px preview.
const boundaries = [128, 420, 681, 939, 1146]

export function Presentation({ children }: { children: ReactNode }) {
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [index, setIndex] = useState(0)
  const [step, setStep] = useState(0)
  const slide = slides[index]
  function select(next: number) {
    setIndex(next)
    setStep(0)
  }
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (step + 1 === slide.count) select((index + 1) % slides.length)
      else setStep(step + 1)
    }, slide.delay)
    return () => window.clearTimeout(timer)
  }, [index, playing, slide, step])

  return <section className="presentation">
    <h1>{t('emptyTitle')}</h1>
    <p className="intro">{t('intro')}</p>
    <section className="showcase" aria-label={t('slides')}>
      <div className="slide-controls">
        {slides.map(({ format }, i) => <button key={format} type="button" aria-pressed={i === index}
          onClick={() => select(i)}>{format}</button>)}
        <button type="button" className="slide-toggle" aria-label={t(playing ? 'stopSlides' : 'startSlides')}
          onClick={() => setPlaying(current => !current)}>{playing ? 'Ⅱ' : '▶'}</button>
      </div>
      <div className="preview-stage" key={index} aria-hidden="true">
        {index === 2 ? <div className="preview-lyrics">
          <div style={{ transform: 'translateY(' + (-step * 1.65) + 'em)' }}>
            {lines.map((line, i) => <div key={line}
              className={i === step ? 'singing' : Math.abs(i - step) === 1 ? 'near' : 'far'}>{line}</div>)}
          </div>
        </div> : <div className={index === 0 ? 'music-paper' : 'music-paper measure-preview'}>
          <img key={index === 0 ? step : 0} src={'/demo/marea-' + (index === 0 ? step + 1 : 1) + '.png'} alt="" />
          {index === 1 && <span style={{ left: boundaries[step] / 12 + '%',
            width: (boundaries[step + 1] - boundaries[step]) / 12 + '%' }} />}
        </div>}
      </div>
      <div className="preview-caption">
        <strong>{t(slide.caption)}</strong>
        <span>{t(slide.unit)} <b key={step}>{step + 1}</b> / {slide.count}</span>
      </div>
    </section>
    {children}
    <footer className="app-info">
      <p>{t('appSummary')}</p>
      <a href="/privacy">{t('privacyTitle')}</a>
    </footer>
  </section>
}
