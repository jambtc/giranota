import { useEffect, useRef, useState } from 'react'
import type { LibraryScore, Setlist } from './score'
import { t } from './messages'

type EditorProps = {
  list: Setlist
  items: LibraryScore[]
  onSave: (list: Setlist) => Promise<void>
  onBack: () => void
}

export function SetlistEditor({ list, items, lists, onSave, onBack }: EditorProps & { lists: Setlist[] }) {
  const [draft, setDraft] = useState(list)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('')
  const [page, setPage] = useState(1)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const sourceIds = lists.find(item => item.id === source)?.scoreIds
  const filtered = items.filter(item =>
    (!sourceIds || sourceIds.includes(item.id)) &&
    [item.name, item.performanceKey, item.notes].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  )
  const pageSize = 10
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, pages)
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  async function save() {
    setPending(true)
    setError(false)
    try {
      await onSave(draft)
      onBack()
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="library setlist-page" aria-label={t(list.name ? 'editSetlist' : 'newSetlist')}>
      <h1 ref={heading} tabIndex={-1}>{t(list.name ? 'editSetlist' : 'newSetlist')}</h1>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <label>{t('setlistName')}<input value={draft.name} required maxLength={120} disabled={pending}
          onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="selection-filters">
          <label>{t('search')}<input type="search" value={query} disabled={pending}
            onChange={event => { setQuery(event.target.value); setPage(1) }} /></label>
          <label>{t('songSource')}
            <select value={source} disabled={pending} onChange={event => { setSource(event.target.value); setPage(1) }}>
              <option value="">{t('allSongs')}</option>
              {lists.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>
        <p>{t('selectedSongs', { count: draft.scoreIds.length })}</p>
        <div className="song-choices">
          {visible.map(item => {
            const checked = draft.scoreIds.includes(item.id)
            return (
              <label className="song-choice" key={item.id}>
                <input type="checkbox" checked={checked} disabled={pending || (!checked && draft.scoreIds.length >= 300)}
                  onChange={event => setDraft({
                    ...draft,
                    scoreIds: event.target.checked ? [...draft.scoreIds, item.id] : draft.scoreIds.filter(id => id !== item.id),
                  })} />
                <span>{item.name}{item.performanceKey && <small>{item.performanceKey}</small>}</span>
              </label>
            )
          })}
        </div>
        {visible.length === 0 && <p>{t('emptySearch')}</p>}
        <nav className="selection-pages" aria-label={t('songPages')}>
          <button type="button" className="plain-button" disabled={pending || currentPage === 1}
            onClick={() => setPage(currentPage - 1)}>{t('previous')}</button>
          <span>{t('page', { current: currentPage, total: pages })}</span>
          <button type="button" className="plain-button" disabled={pending || currentPage === pages}
            onClick={() => setPage(currentPage + 1)}>{t('next')}</button>
        </nav>
        {error && <p className="notice" role="alert">{t('setlistError')}</p>}
        <div className="library-actions">
          <button type="submit" className="primary-button" disabled={pending || !draft.name.trim()}>{t('saveSetlist')}</button>
          <button type="button" className="plain-button" disabled={pending} onClick={onBack}>{t('cancel')}</button>
        </div>
      </form>
    </section>
  )
}

export function SetlistOrder({ list, items, onSave, onBack }: EditorProps) {
  const [ordered, setOrdered] = useState(list)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const scores = new Map(items.map(item => [item.id, item]))

  async function move(index: number, step: number) {
    if (pending) return
    const scoreIds = [...ordered.scoreIds]
    const destination = index + step
    if (destination < 0 || destination >= scoreIds.length) return
    const previous = scoreIds[index]
    scoreIds[index] = scoreIds[destination]
    scoreIds[destination] = previous
    const updated = { ...ordered, scoreIds }
    setPending(true)
    setStatus('idle')
    try {
      await onSave(updated)
      setOrdered(updated)
      setStatus('saved')
    } catch {
      setStatus('error')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="library setlist-page" aria-label={t('editOrder')}>
      <h1 ref={heading} tabIndex={-1}>{t('editOrder')}</h1>
      <h2>{ordered.name}</h2>
      <ol className="setlist-songs order-songs">
        {ordered.scoreIds.map((id, index) => (
          <li key={index}>
            <span>{scores.get(id)?.name || t('missingSong')}</span>
            <div className="setlist-entry-actions">
              <button type="button" className="plain-button" aria-label={t('moveUp')} disabled={pending || index === 0}
                onClick={() => void move(index, -1)}>↑</button>
              <button type="button" className="plain-button" aria-label={t('moveDown')} disabled={pending || index === ordered.scoreIds.length - 1}
                onClick={() => void move(index, 1)}>↓</button>
            </div>
          </li>
        ))}
      </ol>
      <p role={status === 'error' ? 'alert' : 'status'}>
        {t(pending ? 'savingOrder' : status === 'error' ? 'setlistError' : status === 'saved' ? 'orderSaved' : 'autoOrder')}
      </p>
      <button type="button" className="plain-button" disabled={pending} onClick={onBack}>{t('backSetlist')}</button>
    </section>
  )
}
