import { useEffect, useRef, useState } from 'react'
import { fetchMusicTitle, musicLinkBlob, parseMusicLink } from './links'
import type { ScoreSource } from './score'
import { t } from './messages'

export function LinkImport({ busy, onImport, onCancel }: {
  busy: boolean
  onImport: (source: ScoreSource) => void
  onCancel: () => void
}) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  const [titleStatus, setTitleStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const manualTitle = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])

  useEffect(() => {
    setTitleStatus('idle')
    if (manualTitle.current) return
    setName('')
    try { parseMusicLink(url) } catch { return }
    const controller = new AbortController()
    let disposed = false
    let timeout: number | undefined
    const debounce = window.setTimeout(() => {
      setTitleStatus('loading')
      timeout = window.setTimeout(() => controller.abort(), 6000)
      void fetchMusicTitle(url, controller.signal).then(title => {
        if (disposed) return
        if (!manualTitle.current) setName(title)
        setTitleStatus('idle')
      }).catch(() => {
        if (!disposed) setTitleStatus('error')
      }).finally(() => window.clearTimeout(timeout))
    }, 400)
    return () => {
      disposed = true
      window.clearTimeout(debounce)
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [url])

  return (
    <section className="library link-import" aria-label={t('importLink')}>
      <h1 ref={heading} tabIndex={-1}>{t('importLink')}</h1>
      <form onSubmit={event => {
        event.preventDefault()
        setError(false)
        if (!name.trim() || busy) return
        try {
          const blob = musicLinkBlob(url)
          onImport({ name: name.trim(), blob })
        } catch {
          setError(true)
        }
      }}>
        <label>{t('musicUrl')}<input type="url" value={url} required maxLength={2000} disabled={busy}
          aria-invalid={error} aria-describedby={error ? 'link-error' : 'link-help'}
          onChange={event => { setUrl(event.target.value); setError(false) }} /></label>
        <p id="link-help">{t('linkHelp')}</p>
        <label>{t('title')}<input value={name} required maxLength={200} disabled={busy}
          aria-describedby="title-help" onChange={event => {
            manualTitle.current = Boolean(event.target.value.trim())
            setName(event.target.value)
          }} /></label>
        <p id="title-help" role="status">{t(titleStatus === 'loading' ? 'fetchingTitle' :
          titleStatus === 'error' ? 'titleUnavailable' : 'automaticTitle')}</p>
        {error && <p id="link-error" role="alert" className="notice">{t('invalidLink')}</p>}
        <div className="library-actions">
          <button type="submit" className="primary-button" disabled={busy || !name.trim()}>{t('addLink')}</button>
          <button type="button" className="plain-button" disabled={busy} onClick={onCancel}>{t('cancel')}</button>
        </div>
      </form>
    </section>
  )
}
