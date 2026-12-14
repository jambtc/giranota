import { useEffect, useRef, useState } from 'react'
import type { LibraryScore, Setlist } from './score'
import { t } from './messages'

export function Setlists({ lists, busy, onView, onCreate }: {
  lists: Setlist[]
  busy: boolean
  onView: (list: Setlist) => void
  onCreate: () => void
}) {
  return (
    <section className="setlists" aria-label={t('setlists')}>
      <div className="library-heading">
        <h2>{t('setlists')}</h2>
        <button type="button" className="plain-button" disabled={busy} onClick={onCreate}>{t('newSetlist')}</button>
      </div>
      {lists.map(list => (
        <div className="setlist-card setlist-summary" role="group" aria-label={list.name} key={list.id}>
          <div><h3>{list.name}</h3><p>{t('songCount', { count: list.scoreIds.length })}</p></div>
          <button type="button" className="primary-button" disabled={busy} onClick={() => onView(list)}>{t('view')}</button>
        </div>
      ))}
      {lists.length === 0 && <p>{t('emptySetlists')}</p>}
    </section>
  )
}

export function SetlistDetail({ list, items, busy, onOpen, onEdit, onOrder, onDelete, onBack }: {
  list: Setlist
  items: LibraryScore[]
  busy: boolean
  onOpen: (list: Setlist, index: number) => void
  onEdit: () => void
  onOrder: () => void
  onDelete: () => Promise<void>
  onBack: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const [removing, setRemoving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const scores = new Map(items.map(item => [item.id, item]))

  async function remove() {
    setPending(true)
    setError(false)
    try {
      await onDelete()
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="library setlist-page" aria-label={list.name}>
      <button type="button" className="plain-button" disabled={busy || pending} onClick={onBack}>{t('setlists')}</button>
      <h1 ref={heading} tabIndex={-1}>{list.name}</h1>
        <div className="setlist-card" role="group" aria-label={list.name} key={list.id}>
          <p>{t('songCount', { count: list.scoreIds.length })}</p>
          <ol className="setlist-songs">
            {list.scoreIds.map((id, index) => (
              <li key={index}>
                <button type="button" className="setlist-song" disabled={busy || pending || !scores.has(id)}
                  onClick={() => onOpen(list, index)}>{scores.get(id)?.name || t('missingSong')}</button>
                {scores.get(id)?.online && <span className="connection-badge">{t('onlineRequired')}</span>}
              </li>
            ))}
          </ol>
          <div className="library-actions">
            <button type="button" className="primary-button" disabled={busy || pending || !list.scoreIds.length}
              onClick={() => onOpen(list, 0)}>{t('startSetlist')}</button>
            <button type="button" className="plain-button" disabled={busy || pending}
              onClick={onEdit}>{t('editSetlist')}</button>
            <button type="button" className="plain-button" disabled={busy || pending}
              onClick={onOrder}>{t('editOrder')}</button>
            <button type="button" className="plain-button" disabled={busy || pending}
              onClick={() => removing ? void remove() : setRemoving(true)}>
              {t(removing ? 'confirmRemove' : 'deleteSetlist')}
            </button>
            {removing && <button type="button" className="plain-button" disabled={pending}
              onClick={() => setRemoving(false)}>{t('cancel')}</button>}
          </div>
        </div>
      {error && <p className="notice" role="alert">{t('setlistError')}</p>}
    </section>
  )
}
