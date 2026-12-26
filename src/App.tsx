import { useCallback, useEffect, useRef, useState } from 'react'
import { PdfPage, type PageArea } from './PdfPage'
import { isSample, readSetting, writeSetting, libraryAfterImport, listSetlists, saveSetlist, deleteSetlist, type Setlist, openDocument, readScore, saveScore, listScores, updateScore, updatePageTiming, deleteScore, ScoreError, type ScoreSource, type LibraryScore } from './score'
import { MidiReader } from './MidiReader'
import { MxlReader } from './MxlReader'
import { Library, type LibraryView } from './Library'
import { OnlineMusic } from './OnlineMusic'
import { LinkImport } from './LinkImport'
import { keySignatureLabel } from './music'
import { Backup } from './Backup'
import { requestPersistence } from './backup'
import { t } from './messages'
import { PageTimingEditor } from './PageTimingEditor'
import { defaultPageTiming, parsePageTiming, type PageTiming } from './timing'

type Score = OpenScore & { id?: string; bpm?: number; muted?: number[]; name: string; performanceKey: string; notes: string }
type OpenScore = Awaited<ReturnType<typeof openDocument>>
function suggestedKey(document: OpenScore) {
  const song = document.kind === 'mxl' ? document.mxl.midi : document.kind === 'midi' ? document.midi : undefined
  return keySignatureLabel(song?.estimate ?? song?.keySignature)
}

type TimerState = { starting: boolean; seconds: number }
type TimerRun = { page: number; starting: boolean; next: number }

const musicFile = /\.(pdf|mid|midi|kar|mxl|musicxml|xml)$/i
async function importSource(file: File): Promise<ScoreSource> {
  if (!/\.(musicxml|xml)$/i.test(file.name)) return { blob: file, name: file.name }
  const { packMusicXml } = await import('./mxl')
  return { blob: await packMusicXml(file), name: file.name }
}

function useWakeLock(active: boolean) {
  const [awake, setAwake] = useState(false)

  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let disposed = false
    let requesting = false
    let lock: WakeLockSentinel | undefined

    async function acquire() {
      if (document.hidden || requesting || (lock && !lock.released)) return
      requesting = true
      try {
        const acquired = await navigator.wakeLock.request('screen')
        if (disposed || document.hidden) {
          await acquired.release()
          return
        }
        lock = acquired
        setAwake(true)
        acquired.addEventListener('release', () => {
          if (!disposed && lock === acquired) setAwake(false)
        }, { once: true })
      } catch {
        if (!disposed) setAwake(false)
      } finally {
        requesting = false
      }
    }

    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release().catch(() => undefined)
      setAwake(false)
    }
  }, [active])

  return awake
}

function App() {
  const returnView = useRef<LibraryView | undefined>(undefined)
  const [firstVisit, setFirstVisit] = useState<boolean>()
  const [backupOpen, setBackupOpen] = useState(() => ['/backup', '/backup/'].includes(location.pathname))
  const backupScroll = useRef(0)
  const [homeRevision, setHomeRevision] = useState(0)
  const [addingLink, setAddingLink] = useState(false)
  const [score, setScore] = useState<Score>()
  const [setlists, setSetlists] = useState<Setlist[]>([])
  const [queue, setQueue] = useState<{ id: string; index: number }>()
  const [library, setLibrary] = useState<LibraryScore[]>([])
  const [busy, setBusy] = useState(true)
  // The sample button says what is happening while the PDF downloads and opens.
  const [openingDemo, setOpeningDemo] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState(false)
  const [offlineApp, setOfflineApp] = useState(false)
  const [page, setPage] = useState(1)
  const [area, setArea] = useState<PageArea>({ width: 0, height: 0 })
  const [pageTiming, setPageTiming] = useState<PageTiming>(defaultPageTiming)
  const [editingTiming, setEditingTiming] = useState(false)
  const [timer, setTimer] = useState<TimerState>()
  const [keepAwake, setKeepAwake] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const opened = useRef<OpenScore>(null)
  const ticker = useRef<number | undefined>(undefined)
  const timerRun = useRef<TimerRun>(undefined)
  const activeSetlist = setlists.find(list => list.id === queue?.id)
  const hasScore = Boolean(score)
  const pdfActive = score?.kind === 'pdf'
  const pageCount = score?.kind === 'pdf' ? score.pdf.numPages : 0
  const awake = useWakeLock(hasScore && keepAwake)

  const stopTimer = useCallback(() => {
    window.clearInterval(ticker.current)
    ticker.current = undefined
    timerRun.current = undefined
    setTimer(undefined)
  }, [])

  useEffect(() => {
    let disposed = false

    async function restore() {
      try {
        const [{ items, lists }, imported] = await Promise.all([libraryAfterImport(), readSetting('hasImported')])
        const existing = lists.length > 0 || items.some(item => !isSample(item))
        if (existing && !imported) void writeSetting('hasImported', 'yes').catch(() => undefined)
        if (disposed) return
        setFirstVisit(!imported && !existing)
        setLibrary(items)
        setSetlists(lists)
      } catch {
        if (!disposed) {
          setFirstVisit(true)
          setError(t('libraryError'))
        }
      } finally {
        if (!disposed) setBusy(false)
      }
    }

    void restore()
    return () => {
      disposed = true
      void opened.current?.dispose().catch(() => undefined)
      opened.current = null
    }
  }, [])

  useEffect(() => {
    const serviceWorker = navigator.serviceWorker
    if (!serviceWorker) return
    const update = () => setOfflineApp(Boolean(serviceWorker.controller))
    update()
    serviceWorker.addEventListener('controllerchange', update)
    return () => serviceWorker.removeEventListener('controllerchange', update)
  }, [])

  useEffect(() => {
    if (!pdfActive || !stage.current) return
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width)
      const height = Math.floor(entry.contentRect.height)
      setArea(old => old.width === width && old.height === height ? old : { width, height })
    })
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [pdfActive])

  const pageDuration = useCallback((number: number) =>
    pageTiming.mode === 'custom' ? pageTiming.pages[number - 1] : pageTiming.seconds, [pageTiming])

  const turn = useCallback((step: number) => {
    const active = timerRun.current
    const current = active?.page ?? page
    const nextPage = Math.min(pageCount, Math.max(1, current + step))
    if (nextPage === current) return
    setPage(nextPage)
    if (active && nextPage < pageCount && !document.hidden) {
      const seconds = pageDuration(nextPage)
      timerRun.current = { page: nextPage, starting: false, next: performance.now() + seconds * 1000 }
      setTimer({ starting: false, seconds })
    } else {
      stopTimer()
    }
  }, [page, pageCount, pageDuration, stopTimer])

  useEffect(() => {
    if (!pdfActive || editingTiming) return

    function handleKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return
      const step = event.key === 'ArrowRight' || event.key === 'PageDown' ? 1 :
        event.key === 'ArrowLeft' || event.key === 'PageUp' ? -1 : 0
      if (!step) return
      event.preventDefault()
      if (!event.repeat) turn(step)
    }

    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [pdfActive, editingTiming, turn])

  useEffect(() => {
    const pauseOnHide = () => { if (document.hidden) stopTimer() }
    document.addEventListener('visibilitychange', pauseOnHide)
    return () => {
      window.clearInterval(ticker.current)
      document.removeEventListener('visibilitychange', pauseOnHide)
    }
  }, [stopTimer])

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setFullscreen(Boolean(document.fullscreenElement))
    }
  }

  async function load(source: () => Promise<ScoreSource>, selection?: { id: string; index: number }) {
    if (busy) return
    stopTimer()
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const original = await source()
      const document = await openDocument(original)
      const performanceKey = suggestedKey(document)
      const previous = opened.current
      opened.current = document
      setAddingLink(false)
      setQueue(selection)
      setScore({ ...document, name: original.name, performanceKey, notes: '' })
      setPageTiming(defaultPageTiming())
      setEditingTiming(false)
      setPage(1)
      setSaved(false)
      void previous?.dispose().catch(() => undefined)

      try {
        const stored = await saveScore({ ...original, performanceKey })
        setScore({ ...document, id: stored.id, bpm: stored.bpm, muted: stored.muted, name: stored.name, performanceKey: stored.performanceKey, notes: stored.notes })
        if (document.kind === 'pdf' && stored.pageTiming) {
          try { setPageTiming(parsePageTiming(stored.pageTiming, document.pdf.numPages)) } catch {
            // Invalid local settings must not prevent reading the original PDF.
          }
        }
        if (!isSample(stored)) setFirstVisit(false)
        setSaved(true)
        setLibrary((await libraryAfterImport()).items)
        void requestPersistence()
      } catch {
        setError(t('storageError'))
      }
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : ''
      setError(t(failure instanceof ScoreError ? failure.reason :
        reason === 'badMidi' || reason === 'unsupportedMidi' || reason === 'badMxl' ? reason : 'badPdf'))
    } finally {
      setBusy(false)
    }
  }

  async function importMany(files: File[]) {
    if (busy) return
    stopTimer()
    setScore(undefined)
    setQueue(undefined)
    void opened.current?.dispose().catch(() => undefined)
    opened.current = null
    setBusy(true)
    setError('')
    setNotice('')
    const path = (file: File) => file.webkitRelativePath || file.name
    const batch = files.filter(file => musicFile.test(file.name))
      .sort((a, b) => path(a).localeCompare(path(b)))
    let added = 0
    let unreadablePdf = false
    try {
      for (const [index, file] of batch.entries()) {
        setNotice(t('importProgress', { current: index + 1, total: batch.length }))
        try {
          const source = await importSource(file)
          const document = await openDocument(source)
          const performanceKey = suggestedKey(document)
          await document.dispose().catch(() => undefined)
          await saveScore({ ...source, performanceKey }, false)
          added += 1
        } catch (failure) {
          if (failure instanceof ScoreError && failure.reason === 'pdfUnviewable') unreadablePdf = true
          // Invalid or unreadable files are counted as skipped.
        }
      }
      setLibrary((await libraryAfterImport()).items)
      setNotice(t('importResult', { added, skipped: files.length - added }))
      if (unreadablePdf) setError(t('pdfImportSkipped'))
      if (added) { setFirstVisit(false); void requestPersistence() }
    } catch {
      setError(t('storageError'))
    } finally {
      setBusy(false)
    }
  }

  function chooseFiles(list: FileList | null) {
    const files = Array.from(list ?? [])
    if (files.length === 1) void load(() => importSource(files[0]))
    else if (files.length > 1) void importMany(files)
  }

  async function restored(message: string) {
    const { items, lists } = await libraryAfterImport()
    setLibrary(items)
    setSetlists(lists)
    if (items.length || lists.length) setFirstVisit(false)
    setNotice(message)
    void requestPersistence()
  }

  function closeBackup() {
    setBackupOpen(false)
    if (location.pathname !== '/') history.replaceState(null, '', '/')
  }

  function goHome() {
    if (busy) return
    if (backupOpen) closeBackup()
    returnView.current = undefined
    closeReader()
  }

  function closeReader() {
    if (busy) return
    stopTimer()
    setScore(undefined)
    setAddingLink(false)
    setHomeRevision(current => current + 1)
    setQueue(undefined)
    setError('')
    void opened.current?.dispose().catch(() => undefined)
    opened.current = null
  }

  function openLinkForm() {
    if (busy) return
    goHome()
    setAddingLink(true)
  }

  async function editMetadata(id: string, name: string, key: string, notes: string) {
    await updateScore(id, name, key, notes)
    setLibrary(await listScores())
  }

  async function removeScore(id: string) {
    await deleteScore(id)
    setLibrary(await listScores())
    setSetlists(await listSetlists())
  }

  async function editSetlist(list: Setlist) {
    await saveSetlist(list)
    setSetlists(await listSetlists())
  }

  async function removeSetlist(id: string) {
    await deleteSetlist(id)
    setSetlists(await listSetlists())
  }

  function openSetlist(list: Setlist, index: number) {
    void load(async () => {
      const source = await readScore(list.scoreIds[index])
      if (!source) throw new Error('Score unavailable')
      return source
    }, { id: list.id, index })
  }

  function startTimer() {
    if (page >= pageCount || ticker.current !== undefined) return
    timerRun.current = { page, starting: true, next: performance.now() + 3000 }
    setTimer({ starting: true, seconds: 3 })

    ticker.current = window.setInterval(() => {
      if (document.hidden) {
        stopTimer()
        return
      }
      const run = timerRun.current
      if (!run) return
      const now = performance.now()
      if (now >= run.next) {
        if (run.starting) {
          run.starting = false
        } else {
          run.page += 1
          setPage(run.page)
          if (run.page >= pageCount) {
            stopTimer()
            return
          }
        }
        run.next = now + pageDuration(run.page) * 1000
      }
      const remaining = Math.ceil((run.next - now) / 1000)
      setTimer(old => old?.seconds === remaining && old.starting === run.starting ? old : { starting: run.starting, seconds: remaining })
    }, 100)
  }

  return (
    <main className={score ? 'app app-reading' : 'app app-empty'}>
      <header className="topbar">
        <button type="button" className="wordmark" aria-label={t('home')} disabled={busy} onClick={goHome}>
          <img src="/icons/giranota-round-192.png" width="38" height="38" alt="" />
          <span>GiraNota</span>
        </button>
        {firstVisit === false && !score && !addingLink && !backupOpen && <button className="plain-button backup-icon" type="button"
          title={t('backup')} aria-label={t('backup')} disabled={busy}
          onClick={() => {
            backupScroll.current = window.scrollY
            setNotice('')
            setError('')
            setBackupOpen(true)
            window.scrollTo(0, 0)
          }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 17a5 5 0 0 1-.7-9.95A7 7 0 0 1 18.6 9 4 4 0 0 1 18 17M12 21V10m-4 4 4-4 4 4" />
          </svg>
        </button>}
        {score && (
          <div className="topbar-actions">
            {saved && (score.kind === 'link' || offlineApp) && <span className={score.kind === 'link' ? 'connection-badge' : 'offline-badge'}>
              {t(score.kind === 'link' ? 'onlineRequired' : 'offline')}
            </span>}
          </div>
        )}
      </header>

      <input ref={input} id="import-files" type="file" multiple hidden
        accept=".pdf,.mid,.midi,.kar,.mxl,.musicxml,.xml,application/pdf,audio/midi,audio/x-midi,application/vnd.recordare.musicxml"
        onChange={event => {
          const files = event.currentTarget.files
          chooseFiles(files)
          event.currentTarget.value = ''
        }}
      />
      <input ref={element => {
        folder.current = element
        if (element) element.webkitdirectory = true
      }} id="import-folder" type="file" hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (files.length) void importMany(files)
        }}
      />

      {error && <p className="notice" role="alert">{error}</p>}
      {notice && <p className="import-notice" role="status">{notice}</p>}

      {addingLink ? <LinkImport busy={busy} onCancel={goHome}
        onImport={source => void load(async () => source)} /> : score ? (
        <div className={score.notes ? "reader reader-with-notes" : "reader"}>
          <div className="reader-heading">
            <button className="plain-button reader-back" aria-label={t('back')} disabled={busy} onClick={closeReader}>←</button>
            <h1 title={score.name}>{score.name}</h1>
            {score.performanceKey && <span className="performance-key" title={t('performanceKey')}>{score.performanceKey}</span>}
            {score.kind !== 'link' && document.fullscreenEnabled && (
              <button type="button" className="plain-button fullscreen" onClick={() => void toggleFullscreen()}>
                {t(fullscreen ? 'exitFullscreen' : 'fullscreen')}
              </button>
            )}
            {activeSetlist && queue && <nav className="queue-navigation" aria-label={t('setlists')}>
              <span>{activeSetlist.name} · {t('queuePosition', { current: queue.index + 1, total: activeSetlist.scoreIds.length })}</span>
              <div>
                <button type="button" className="plain-button" disabled={busy || queue.index === 0}
                  onClick={() => openSetlist(activeSetlist, queue.index - 1)}>{t('previousSong')}</button>
                <button type="button" className="plain-button" disabled={busy || queue.index >= activeSetlist.scoreIds.length - 1}
                  onClick={() => openSetlist(activeSetlist, queue.index + 1)}>{t('nextSong')}</button>
              </div>
            </nav>}
          </div>

          {score.notes && <details className="performance-notes">
            <summary>{t('notes')}</summary><p>{score.notes}</p>
          </details>}

          {busy && !score.id && (score.kind === 'mxl' || score.kind === 'midi') ? <p role="status">{t('loading')}</p>
            : score.kind === 'link' ? <OnlineMusic link={score.link} />
            : score.kind === 'mxl' ? <MxlReader key={score.id ?? score.name} score={score.mxl} settings={score} />
            : score.kind === 'midi' ? <MidiReader key={score.id ?? score.name} song={score.midi} settings={score} /> : <>
          <section className="stage" aria-label={t('score')} ref={stage}>
            {[page, page + 1].filter(number => number <= pageCount).map(number => (
              <PdfPage key={`${score.pdf.fingerprints[0]}-${number}`}
                pdf={score.pdf} number={number} visible={number === page} area={area} />
            ))}
            <div className="tap-zones">
              <button type="button" aria-label={t('previous')} disabled={page === 1} tabIndex={-1} onClick={() => turn(-1)} />
              <button type="button" aria-label={t('next')} disabled={page === pageCount} tabIndex={-1} onClick={() => turn(1)} />
            </div>
          </section>

          <footer className="controls">
            <nav className="pagination" aria-label={t('score')}>
              <button type="button" aria-label={t('previous')} className="arrow" onClick={() => turn(-1)} disabled={page === 1}>←</button>
              <output className="page-number" aria-live="polite">{t('page', { current: page, total: pageCount })}</output>
              <button type="button" aria-label={t('next')} className="arrow" onClick={() => turn(1)} disabled={page === pageCount}>→</button>
            </nav>
            <div className="timing" role="group" aria-label={t('timing')}>
              <span className="timing-summary">{pageTiming.mode === 'uniform'
                ? t('uniformTimingCurrent', { seconds: pageTiming.seconds })
                : page < pageCount ? t('customTimingCurrent', { page, seconds: pageTiming.pages[page - 1] }) : t('customTiming')}</span>
              <button type="button" className="plain-button" disabled={Boolean(timer) || busy || !score.id}
                onClick={() => setEditingTiming(true)}>{t('pageTiming')}</button>
              <button type="button" className="primary-button" disabled={page >= pageCount || busy}
                onClick={timer ? stopTimer : startTimer}>
                {t(timer ? 'pause' : 'start')}
              </button>
              {timer && <span className="timer-value">{t(timer.starting ? 'countdown' : 'remaining', { seconds: timer.seconds })}</span>}
            </div>
            <div className="reader-options">
              <span>{t('keyboard')}</span>
              {'wakeLock' in navigator && (
                <button type="button" className="plain-button" aria-pressed={keepAwake}
                  onClick={() => setKeepAwake(current => !current)}>
                  {t(awake ? 'awake' : 'keepAwake')}
                </button>
              )}
            </div>
          </footer>
          {editingTiming && <PageTimingEditor timing={pageTiming} pageCount={pageCount}
            onClose={() => setEditingTiming(false)} onSave={async timing => {
              if (!score.id) throw new Error('Score unavailable')
              await updatePageTiming(score.id, timing, pageCount)
              setPageTiming(timing)
            }} />}
          </>}
        </div>
      ) : (
        <Library firstVisit={firstVisit} key={homeRevision} view={returnView.current} remember={view => { returnView.current = view }} items={library} lists={setlists} onSaveSetlist={editSetlist}
          onDeleteSetlist={removeSetlist} onOpenSetlist={openSetlist} busy={busy}
          onImportFiles={() => input.current?.click()} onImportFolder={() => folder.current?.click()} onImportLink={openLinkForm}
          onOpen={id => void load(async () => {
            const source = await readScore(id)
            if (!source) throw new Error('Score unavailable')
            return source
          })}
          onSave={editMetadata} onDelete={removeScore}
          backupPage={backupOpen && <Backup onBack={() => {
            closeBackup()
            setNotice('')
            requestAnimationFrame(() => window.scrollTo(0, backupScroll.current))
          }} items={library} lists={setlists} busy={busy} onBusyChange={setBusy} onRestored={restored} />}
          emptyActions={<span aria-live="polite"><button type="button" className="plain-button" disabled={busy}
            aria-busy={openingDemo} onClick={() => {
              setOpeningDemo(true)
              void load(async () => {
                const response = await fetch('/demo/marea.pdf')
                if (!response.ok) throw new Error('Sample could not be loaded')
                return { name: t('sample'), blob: await response.blob() }
              }).finally(() => setOpeningDemo(false))
            }}>{openingDemo ? t('loading') : t('demo')}</button></span>} />
      )}
    </main>
  )
}

export default App
