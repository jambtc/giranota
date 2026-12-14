import { useEffect, useRef, useState } from 'react'
import { t } from './messages'
import { parsePageTiming, type PageTiming } from './timing'

export function PageTimingEditor({ timing, pageCount, onSave, onClose }: {
  timing: PageTiming
  pageCount: number
  onSave: (timing: PageTiming) => Promise<void>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState(timing.mode)
  const [seconds, setSeconds] = useState(String(timing.seconds))
  const [pages, setPages] = useState(() => Array.from({ length: pageCount - 1 }, (_, index) =>
    String(timing.pages[index] ?? timing.seconds)))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<'intervalError' | 'timingSaveError'>()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  async function save() {
    let value: PageTiming
    try {
      value = parsePageTiming({ mode, seconds: Number(seconds), pages: mode === 'custom' ? pages.map(Number) : [] }, pageCount)
    } catch {
      setError('intervalError')
      return
    }
    setPending(true)
    setError(undefined)
    try {
      await onSave(value)
      onClose()
    } catch {
      setError('timingSaveError')
      setPending(false)
    }
  }

  return (
    <dialog ref={dialog} className="timing-dialog" aria-labelledby="page-timing-title"
      onCancel={event => { event.preventDefault(); if (!pending) onClose() }}>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <h2 id="page-timing-title">{t('pageTiming')}</h2>
        <p id="page-timing-help">{t('pageTimingHelp')}</p>
        <fieldset disabled={pending} aria-describedby="page-timing-help">
          <label>{t('timingMode')}
            <select value={mode} onChange={event => { setMode(event.target.value as PageTiming['mode']); setError(undefined) }}>
              <option value="uniform">{t('uniformTiming')}</option>
              <option value="custom" disabled={pageCount < 2}>{t('customTiming')}</option>
            </select>
          </label>
          {mode === 'uniform' ? <label>{t('interval')}
            <input type="number" min={2} max={600} step={1} required value={seconds}
              onChange={event => { setSeconds(event.target.value); setError(undefined) }} />
          </label> : <div className="page-timing-list">
            {pages.map((value, index) => <label key={index}>
              {t('pageDuration', { page: index + 1 })}
              <input type="number" min={2} max={600} step={1} required value={value}
                onChange={event => { setPages(old => old.map((item, position) => position === index ? event.target.value : item)); setError(undefined) }} />
            </label>)}
          </div>}
          <p>{t('lastPageTiming')}</p>
        </fieldset>
        {error && <p className="interval-error" role="alert">{t(error)}</p>}
        <div className="library-actions">
          <button type="submit" className="primary-button" disabled={pending}>{t('save')}</button>
          <button type="button" className="plain-button" disabled={pending} onClick={onClose}>{t('cancel')}</button>
        </div>
      </form>
    </dialog>
  )
}
