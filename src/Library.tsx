import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LibraryScore, Setlist } from './score'
import { Presentation } from './Presentation'
import { ImportMusic } from './ImportMusic'
import { SetlistEditor, SetlistOrder } from './SetlistEditor'
import { Setlists, SetlistDetail } from './Setlists'
import { Dashboard, category, formats, type Category } from './Dashboard'
import { t } from './messages'

export type LibraryView = {
  screen: 'dashboard' | 'songs' | 'setlists'
  query: string
  selectedId?: string
  filters: Category[]
  page: number
  scroll: number
}

function LibraryItem({ item, busy, onOpen, onSave, onDelete }: {
  item: LibraryScore
  busy: boolean
  onOpen: (id: string) => void
  onSave: (id: string, name: string, key: string, notes: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(item.name)
  const [key, setKey] = useState(item.performanceKey)
  const [notes, setNotes] = useState(item.notes)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function save() {
    setPending(true)
    setError(false)
    try {
      await onSave(item.id, name, key, notes)
      setEditing(false)
    } catch {
      setError(true)
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    setPending(true)
    setError(false)
    try {
      await onDelete(item.id)
    } catch {
      setError(true)
      setPending(false)
    }
  }

  return (
    <article className="library-item">
      {editing ? (
        <form onSubmit={event => { event.preventDefault(); void save() }}>
          <label>{t('title')}<input value={name} required maxLength={200} disabled={pending}
            onChange={event => setName(event.target.value)} /></label>
          <label>{t('performanceKey')}<input value={key} maxLength={40} disabled={pending}
            onChange={event => setKey(event.target.value)} /></label>
          <label>{t('notes')}<textarea value={notes} maxLength={4000} rows={4} disabled={pending}
            onChange={event => setNotes(event.target.value)} /></label>
          <div className="library-actions">
            <button type="submit" className="primary-button" disabled={pending || !name.trim()}>{t('save')}</button>
            <button type="button" className="plain-button" disabled={pending} onClick={() => setEditing(false)}>{t('cancel')}</button>
          </div>
        </form>
      ) : (
        <>
          <span className="format-badge">{item.format === 'youtube' ? 'YouTube' : item.format === 'spotify' ? 'Spotify' : item.format?.toUpperCase()}</span>
          <button type="button" className="score-link" disabled={busy || pending} onClick={() => onOpen(item.id)}>
            {item.online ? item.name : item.name.replace(/\.(?:midi?|kar|pdf|mxl|musicxml|xml)$/i, '') || item.name}
          </button>
          {item.online && <span className="connection-badge">{t('onlineRequired')}</span>}
          {item.performanceKey && <p className="key-label">{t('performanceKey')} · {item.performanceKey}</p>}
          {item.notes && <p className="library-notes">{item.notes}</p>}
          <div className="library-actions">
            <button type="button" className="plain-button" disabled={busy || pending} onClick={() => {
              setName(item.name); setKey(item.performanceKey); setNotes(item.notes)
              setError(false); setConfirming(false); setEditing(true)
            }}>{t('edit')}</button>
            <button type="button" className="plain-button" disabled={busy || pending}
              onClick={() => confirming ? void remove() : setConfirming(true)}>
              {t(confirming ? 'confirmRemove' : 'remove')}
            </button>
            {confirming && <button type="button" className="plain-button" disabled={pending}
              onClick={() => setConfirming(false)}>{t('cancel')}</button>}
          </div>
        </>
      )}
      {error && <p role="alert">{t('metadataError')}</p>}
    </article>
  )
}

export function Library({ firstVisit, view, remember, items, lists, onSaveSetlist, onDeleteSetlist, onOpenSetlist, busy, onImportFiles, onImportFolder, onImportLink, onOpen, onSave, onDelete, backupPage, emptyActions }: {
  firstVisit: boolean | undefined
  view?: LibraryView
  remember: (view: LibraryView) => void
  items: LibraryScore[]
  lists: Setlist[]
  onSaveSetlist: (list: Setlist) => Promise<void>
  onDeleteSetlist: (id: string) => Promise<void>
  onOpenSetlist: (list: Setlist, index: number) => void
  busy: boolean
  onImportFiles: () => void
  onImportFolder: () => void
  onImportLink: () => void
  onOpen: (id: string) => void
  onSave: (id: string, name: string, key: string, notes: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  backupPage?: ReactNode
  emptyActions?: ReactNode
}) {
  const [screen, setScreen] = useState<LibraryView['screen']>(view?.screen ?? 'dashboard')
  const [query, setQuery] = useState(view?.query ?? '')
  const [selectedId, setSelectedId] = useState<string | undefined>(view?.selectedId)
  const [filters, setFilters] = useState<Category[]>(view?.filters ?? [...formats])
  const [page, setPage] = useState(view?.page ?? 1)
  const saveView = () => remember({ screen, query, selectedId, filters, page, scroll: window.scrollY })
  useEffect(() => { if (view) window.scrollTo(0, view.scroll) }, [])
  const [editor, setEditor] = useState<{ list: Setlist; mode: 'select' | 'order' }>()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [screen, selectedId, editor])
  const selected = lists.find(list => list.id === selectedId)
  const filtered = items.filter(item => (screen !== 'songs' || filters.includes(category(item))) &&
    [item.name, item.performanceKey, item.notes].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  )
  const pages = Math.max(1, Math.ceil(filtered.length / 50))
  const current = Math.min(page, pages)
  const filteredLists = lists.filter(list => list.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const searching = screen === 'dashboard' && Boolean(query.trim())
  const createList = () => {
    setScreen('setlists'); setSelectedId(undefined); setQuery('')
    setEditor({ list: { id: crypto.randomUUID(), name: '', scoreIds: [] }, mode: 'select' })
  }

  function navigate(next: typeof screen) {
    setPage(1)
    setFilters([...formats])
    setScreen(next)
    setSelectedId(undefined)
    setQuery('')
  }

  if (firstVisit === undefined) return null
  if (backupPage) return backupPage
  if (firstVisit) return <Presentation>
    <ImportMusic first busy={busy} onFiles={onImportFiles} onFolder={onImportFolder} onLink={onImportLink} />
    <div className="presentation-demo">{emptyActions}
      <a href="/demo/marea.mxl" download="Marea di vetro.mxl">{t('downloadMxl')}</a>
    </div>
  </Presentation>

  if (editor) {
    const props = { list: editor.list, items, onSave: onSaveSetlist, onBack: () => setEditor(undefined) }
    return editor.mode === 'order'
      ? <SetlistOrder {...props} />
      : <SetlistEditor {...props} lists={lists} />
  }

  if (selected) {
    return <SetlistDetail list={selected} items={items} busy={busy} onOpen={(list, index) => { saveView(); onOpenSetlist(list, index) }}
      onEdit={() => setEditor({ list: selected, mode: 'select' })}
      onOrder={() => setEditor({ list: selected, mode: 'order' })}
      onDelete={async () => { await onDeleteSetlist(selected.id); setSelectedId(undefined) }}
      onBack={() => navigate('setlists')} />
  }

  return (
    <section className="library" aria-label={t('library')}>
      <label className="search-label">{t('search')}
        <input type="search" value={query} onChange={event => { setPage(1); setQuery(event.target.value) }} />
      </label>
      <div className={screen === 'dashboard' ? 'library-heading dashboard-actions' : 'library-heading'}>
        <h1 ref={heading} tabIndex={-1}>{t(screen)}</h1>
        {screen === 'dashboard' && <ImportMusic busy={busy}
          onFiles={onImportFiles} onFolder={onImportFolder} onLink={onImportLink} />}
      </div>
      <nav className="library-navigation" aria-label={t('library')}>
        {screen !== 'dashboard' && <button className="plain-button" disabled={busy} onClick={() => navigate('dashboard')}>← {t('back')}</button>}
        {(['songs', 'setlists'] as const).filter(next => next !== screen).map(next => (
          <button type="button" className="plain-button" key={next}
            aria-label={t(next)} disabled={busy}
            onClick={() => navigate(next)}>{t(next)}
            <span className="navigation-count">{next === 'songs' ? items.length : lists.length}</span>
          </button>
        ))}
      </nav>
      {screen === 'dashboard' && !searching && <>
        <Dashboard items={items} onFilter={format => { navigate('songs'); setFilters([format]) }} />
        {items.length === 0 && <div className="dashboard-empty"><h2>{t('emptyTitle')}</h2>
          <p>{t(busy ? 'loading' : 'emptyDescription')}</p>{emptyActions}</div>}
        <footer className="app-info">
          <a href="/privacy">{t('privacyTitle')}</a>
        </footer>
      </>}
      {searching && <h2>{t('searchResults')}</h2>}
      {(screen === 'songs' || searching) && <>
        {screen === 'songs' && <div className="format-filters">
          {formats.filter(format => format !== 'other' || items.some(item => category(item) === 'other') || filters.length === 1 && filters[0] === 'other').map(format => (
            <button type="button" key={format} aria-pressed={filters.includes(format)}
              className={filters.includes(format) ? 'primary-button' : 'plain-button'}
              onClick={() => {
                setPage(1)
                setFilters(filters.includes(format) ? filters.filter(value => value !== format) : [...filters, format])
              }}>{format === 'other' ? t('otherMusic') : format.toUpperCase()}</button>
          ))}
        </div>}
        {pages > 1 && <div className="format-filters">
          <button className="plain-button" disabled={current === 1} onClick={() => setPage(current - 1)}>{t('previous')}</button>
          <span>{t('page', { current, total: pages })}</span>
          <button className="plain-button" disabled={current === pages} onClick={() => setPage(current + 1)}>{t('next')}</button>
        </div>}
        <div className="library-list">
          {filtered.slice((current - 1) * 50, current * 50).map(item => <LibraryItem key={item.id} item={item} busy={busy}
            onOpen={id => { saveView(); onOpen(id) }} onSave={onSave} onDelete={onDelete} />)}
        </div>
        {filtered.length === 0 && <p>{t('emptySearch')}</p>}
      </>}
      {(screen === 'setlists' || searching) && <Setlists lists={filteredLists} busy={busy}
        onCreate={createList} onView={list => { setScreen('setlists'); setQuery(''); setSelectedId(list.id) }} />}
    </section>
  )
}
