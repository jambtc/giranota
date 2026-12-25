import { DriveError, authorize, configured, loadGoogle, Drive, type Snapshot } from './drive'
import { useEffect, useRef, useState } from 'react'
import { BackupError, combinePlans, exportBackup, prepareRestore, storageStatus, type CombinedPlan, type RestorePlan } from './backup'
import { readScore, libraryStats, readSetting, restoreLibrary, writeSetting, type LibraryScore, type Setlist } from './score'
import { language, t } from './messages'

type Phase =
  | { name: 'idle' }
  | { name: 'drive' }
  | { name: 'confirmExport'; scores: number; bytes: number }
  | { name: 'exporting'; done: number; total: number }
  | { name: 'checking'; done: number; total: number }
  | { name: 'review'; plan: CombinedPlan; replace: boolean }
  | { name: 'restoring' }

const megabytes = (bytes: number) => Math.max(1, Math.ceil(bytes / (1024 * 1024)))

async function preparePlans(files: Blob[], onProgress: (done: number, total: number) => void, signal: AbortSignal) {
  const plans: RestorePlan[] = []
  for (const file of files) plans.push(await prepareRestore(file, onProgress, signal))
  return combinePlans(plans)
}

export function Backup({ items, lists, busy, onBack, onBusyChange, onRestored }: {
  items: LibraryScore[]
  lists: Setlist[]
  busy: boolean
  onBack: () => void
  onBusyChange: (busy: boolean) => void
  onRestored: (message: string) => Promise<void>
}) {
  const [phase, setPhase] = useState<Phase>({ name: 'idle' })
  const [error, setError] = useState('')
  const [lastBackup, setLastBackup] = useState<string>()
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof storageStatus>>>()
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<AbortController>(null)
  const [ready, setReady] = useState(false)
  const [driveAction, setDriveAction] = useState(false)
  const [scriptFailed, setScriptFailed] = useState(false)
  useEffect(() => {
    if (!configured) return
    let disposed = false
    const timer = window.setTimeout(async () => {
      try {
        await loadGoogle()
        if (disposed) return
        setReady(true)
      } catch {
        if (!disposed) setScriptFailed(true)
      }
    }, 0)
    return () => { disposed = true; window.clearTimeout(timer) }
  }, [])

  const attemptedResume = useRef(false)
  useEffect(() => {
    if (!ready || busy || phase.name !== 'idle' || attemptedResume.current) return
    attemptedResume.current = true
    const session = Drive.resume()
    if (session) void transfer('resume', session)
  }, [ready, busy, phase.name])

  const [account, setAccount] = useState('')
  const [drive, setDrive] = useState<Drive>()
  const [copies, setCopies] = useState<Snapshot[]>([])
  const [selected, setSelected] = useState('')
  const [synced, setSynced] = useState(false)
  const [saved, setSaved] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [exported, setExported] = useState(0)
  const working = phase.name === 'drive' || phase.name === 'exporting' || phase.name === 'checking' || phase.name === 'restoring'

  useEffect(() => {
    let disposed = false
    void Promise.all([readSetting('lastBackup').catch(() => undefined), storageStatus()]).then(([date, status]) => {
      if (disposed) return
      setLastBackup(typeof date === 'string' ? date : undefined)
      setStorage(status)
    })
    return () => { disposed = true }
  }, [items, lists])

  useEffect(() => () => cancel.current?.abort(), [])

  function begin() {
    setError('')
    onBusyChange(true)
    cancel.current = new AbortController()
    return cancel.current.signal
  }

  function end(next: Phase = { name: 'idle' }) {
    cancel.current = null
    onBusyChange(false)
    setPhase(next)
  }

  async function transfer(action: 'connect' | 'resume' | 'save' | 'restore' | 'sync' | 'delete', resumed?: Drive) {
    setDriveAction(true)
    const signal = begin()
    setPhase({ name: 'drive' })
    setSynced(false)
    setSaved(false)
    setDeleted(false)
    setConfirmDelete(false)
    setExported(0)
    try {
      const session = action === 'connect' ? await authorize() : resumed ?? drive!
      signal.throwIfAborted()
      if (action === 'connect' || action === 'resume') setAccount(await session.account(signal))
      if (action === 'restore') {
        const copy = copies.find(item => item.id === selected)
        if (!copy) throw new Error('Missing copy')
        const blobs = await session.read(copy, signal)
        const plan = await preparePlans(blobs, (done, total) => setPhase({ name: 'checking', done, total }), signal)
        signal.throwIfAborted()
        end({ name: 'review', plan, replace: false })
        return
      }
      if (action === 'delete') {
        const copy = copies.find(item => item.id === selected)
        if (!copy) throw new Error('Missing copy')
        await session.remove(copy, signal)
        setDeleted(true)
      }
      let upload = action === 'save'
      let head: Snapshot | undefined
      if (action === 'sync') {
        head = (await session.list(signal))[0]
        upload = items.length > 0
        if (head) {
          const blobs = await session.read(head, signal)
          const plan = await preparePlans(blobs, (done, total) => setPhase({ name: 'checking', done, total }), signal)
          const local = new Map(items.map(item => [item.id, item]))
          const localLists = new Map(lists.map(list => [list.id, list]))
          const conflict = () => { throw new Error('conflict') }
          for (const score of plan.scores) {
            signal.throwIfAborted()
            if (!local.delete(score.id)) continue
            const prior = await readScore(score.id)
            if (!prior || prior.name !== score.name || prior.notes !== score.notes ||
              prior.performanceKey !== score.performanceKey || JSON.stringify(prior.pageTiming) !== JSON.stringify(score.pageTiming) ||
              prior.blob.size !== score.blob.size) conflict()
            const hash = async (file: Blob) => new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())).join(',')
            if (await hash(prior!.blob) !== await hash(score.blob)) conflict()
          }
          for (const list of plan.setlists) {
            const prior = localLists.get(list.id)
            if (prior && (prior.name !== list.name || JSON.stringify(prior.scoreIds) !== JSON.stringify(list.scoreIds))) conflict()
            localLists.delete(list.id)
          }
          signal.throwIfAborted()
          const result = await restoreLibrary(plan.scores, plan.setlists, 'merge')
          await onRestored(t('restoreDone', result))
          upload = local.size + localLists.size > 0
        }
      }
      if (upload) {
        const blobs = await exportBackup((done, total) => setPhase({ name: 'exporting', done, total }), signal)
        setPhase({ name: 'drive' })
        if (action === 'sync' && (await session.list(signal))[0]?.id !== head?.id) throw new Error('conflict')
        await session.save(blobs, signal)
        setSaved(true)
      }
      const entries = await session.list(signal)
      signal.throwIfAborted()
      if (action === 'connect') session.remember()
      setSynced(action === 'sync')
      setDrive(session)
      setCopies(entries)
      setSelected(entries[0]?.id ?? '')
    } catch (failure) {
      if (signal.aborted) return end()
      if (failure instanceof DriveError) {
        setError(t(failure.reason, { status: failure.status, operation: t(failure.operation) }))
        if (failure.reason === 'driveExpired' || failure.reason === 'driveConsent') {
          Drive.forget()
          setDrive(undefined); setAccount(''); setCopies([]); setSelected('')
        }
      } else if (failure instanceof BackupError) setError(t(failure.reason, failure.values))
      else if (failure instanceof Error && failure.message === 'conflict') setError(t('syncConflict'))
      else setError(t('driveError'))
    }
    end()
  }

  async function prepareExport() {
    setDriveAction(false)
    begin()
    try {
      const stats = await libraryStats()
      end({ name: 'confirmExport', scores: stats.scores, bytes: stats.bytes })
    } catch (failure) {
      setError(failure instanceof BackupError ? t(failure.reason, failure.values) : t('exportError'))
      end()
    }
  }

  async function download() {
    const signal = begin()
    setPhase({ name: 'exporting', done: 0, total: items.length })
    setExported(0)
    try {
      const blobs = await exportBackup((done, total) => setPhase({ name: 'exporting', done, total }), signal)
      const now = new Date()
      const day = now.toISOString().slice(0, 10)
      for (const [index, blob] of blobs.entries()) {
        // A pause between files keeps browsers from dropping consecutive downloads.
        if (index) await new Promise(resolve => window.setTimeout(resolve, 800))
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = blobs.length > 1
          ? `giranota-backup-${day}-${t('partFile', { index: index + 1, total: blobs.length })}.zip`
          : `giranota-backup-${day}.zip`
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 120_000)
      }
      if (blobs.length > 1) setExported(blobs.length)
      await writeSetting('lastBackup', now.toISOString()).catch(() => undefined)
      setLastBackup(now.toISOString())
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof BackupError ? t(failure.reason, failure.values) : t('exportError'))
    } finally {
      end()
    }
  }

  async function check(files: File[]) {
    setDriveAction(false)
    setExported(0)
    const signal = begin()
    setPhase({ name: 'checking', done: 0, total: 0 })
    try {
      const plan = await preparePlans(files, (done, total) => setPhase({ name: 'checking', done, total }), signal)
      end({ name: 'review', plan, replace: false })
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof BackupError ? t(failure.reason, failure.values) : t('backupRead'))
      end()
    }
  }

  async function restore(plan: CombinedPlan, mode: 'merge' | 'replace') {
    if (mode === 'replace' && !plan.complete) return
    const local = new Set(items.map(item => item.id))
    const needed = mode === 'replace'
      ? plan.bytes - (await libraryStats().catch(() => ({ bytes: 0 }))).bytes
      : plan.scores.filter(score => !local.has(score.id)).reduce((total, score) => total + score.blob.size, 0)
    if (storage?.quota !== undefined && storage.usage !== undefined && needed > storage.quota - storage.usage) {
      setError(t('backupSpace'))
      return
    }
    begin()
    setPhase({ name: 'restoring' })
    try {
      const result = await restoreLibrary(plan.scores, plan.setlists, mode)
      end()
      await onRestored(t('restoreDone', result))
    } catch {
      setError(t('backupRestoreError'))
      end()
    }
  }

  const localScores = new Set(items.map(item => item.id))
  const localLists = new Set(lists.map(list => list.id))
  const date = lastBackup && new Date(lastBackup).toLocaleString(language === 'it' ? 'it-IT' : 'en-GB',
    { dateStyle: 'medium', timeStyle: 'short' })

  const progress = phase.name === 'confirmExport' ? (
        <div className="backup-panel">
          <p>{t('backupSummary', { scores: phase.scores, setlists: lists.length, size: megabytes(phase.bytes) })}</p>
          <div className="library-actions">
            <button type="button" className="primary-button" disabled={busy} onClick={() => void download()}>{t('downloadBackup')}</button>
            <button type="button" className="plain-button" onClick={() => setPhase({ name: 'idle' })}>{t('cancel')}</button>
          </div>
        </div>
      ) : phase.name === 'review' ? (
        <div className="backup-panel">
          <p>{t('restoreSummary', {
            scores: phase.plan.scores.length,
            newScores: phase.plan.scores.filter(score => !localScores.has(score.id)).length,
            setlists: phase.plan.setlists.length,
            newSetlists: phase.plan.setlists.filter(list => !localLists.has(list.id)).length,
          })}</p>
          {phase.plan.parts && <p>{t('restoreParts', phase.plan.parts)}</p>}
          {!phase.plan.complete && <p className="notice">{t('restorePartsMissing')}</p>}
          {phase.replace && <p className="notice">{t('replaceWarning')}</p>}
          <div className="library-actions">
            <button type="button" className="primary-button" disabled={busy} onClick={() => void restore(phase.plan, 'merge')}>{t('merge')}</button>
            <button type="button" className="plain-button" disabled={busy || !phase.plan.complete}
              onClick={() => phase.replace ? void restore(phase.plan, 'replace') : setPhase({ ...phase, replace: true })}>
              {t(phase.replace ? 'confirmReplace' : 'replace')}
            </button>
            <button type="button" className="plain-button" onClick={() => setPhase({ name: 'idle' })}>{t('cancel')}</button>
          </div>
        </div>
      ) : working ? (
        <div className="backup-panel">
          <p role="status">{phase.name === 'drive' ? t('driveBusy') : phase.name === 'restoring' ? t('restoring') :
            t(phase.name === 'exporting' ? 'exportProgress' : 'checkProgress', { done: phase.done, total: phase.total })}</p>
          {phase.name !== 'restoring' && <button type="button" className="plain-button"
            onClick={() => cancel.current?.abort()}>{t('cancel')}</button>}
        </div>
      ) : null

  return (
    <section className="library backup" aria-label={t('backup')}>
      <div className="backup-heading">
        <button type="button" className="plain-button" disabled={busy} onClick={onBack}>← {t('back')}</button>
        <h1>{t('backup')}</h1>
      </div>
      {storage?.persisted !== undefined && <p>
        {t(storage.persisted ? 'storagePersistent' : 'storageBestEffort')}
        {storage.usage !== undefined && ` ${t('storageUsage', { size: megabytes(storage.usage) })}`}
      </p>}
      <div className="backup-card">
        <h2>{t('zipTitle')}</h2>
        <p>{date ? `${t('lastBackup')} ${date}` : t('noBackup')}</p>
      <input ref={input} id="restore-backup" type="file" accept=".zip,application/zip" multiple hidden
        onChange={event => {
          const files = [...event.currentTarget.files ?? []]
          event.currentTarget.value = ''
          if (files.length) void check(files)
        }} />

        {!driveAction && progress ? progress : <div className="library-actions">
          <button type="button" className="plain-button" disabled={busy || !!progress || items.length === 0}
            onClick={() => void prepareExport()}>{t('exportBackup')}</button>
          <button type="button" className="plain-button" disabled={busy || !!progress} onClick={() => input.current?.click()}>{t('restoreBackup')}</button>
        </div>}
        {exported > 0 && !progress && <p role="status">{t('backupPartsDone', { parts: exported })}</p>}
      </div>
      <div className="backup-card drive-panel">
        <h2>Google Drive</h2>
        <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('privacyTitle')}</a>
        {scriptFailed && <p>{t('driveScript')}</p>}
        {!configured ? <p>{t('driveMissing')}</p> : <>
          <p>{t('driveHelp')}</p>
          {driveAction && progress ? progress : !drive ? <button className="plain-button" disabled={busy || !!progress || !ready} onClick={() => void transfer('connect')}>
            {t('driveAccess')}</button> : <>
            <strong>{account}</strong><p>{t('syncHelp')}</p>
            <button className="primary-button" disabled={busy || !!progress} onClick={() => void transfer('sync')}>{t('syncDrive')}</button>
            <p>{t('driveRestoreHelp')}</p>
            {copies.length ? <label>{t('driveCopies')}<select value={selected}
              onChange={event => { setSelected(event.target.value); setConfirmDelete(false) }}>
              {copies.map(copy => <option key={copy.id} value={copy.id}>{new Date(copy.createdTime).toLocaleString()} · {megabytes(copy.size)} MB
                {copy.parts.length > 1 ? ` · ${t('driveCopyParts', { parts: copy.parts.length })}` : ''}</option>)}
            </select></label> : <p>{t('driveEmpty')}</p>}
            {confirmDelete && <p className="notice">{t('driveDeleteWarning')}</p>}
            <div className="library-actions">
              <button className="primary-button" disabled={busy || !!progress || !items.length} onClick={() => void transfer('save')}>{t('driveSave')}</button>
              <button className="plain-button" disabled={busy || !!progress || !selected} onClick={() => void transfer('restore')}>{t('driveLoad')}</button>
              <button className="plain-button" disabled={busy || !!progress || !selected}
                onClick={() => confirmDelete ? void transfer('delete') : setConfirmDelete(true)}>
                {t(confirmDelete ? 'driveDeleteConfirm' : 'driveDelete')}
              </button>
              {confirmDelete && <button className="plain-button" onClick={() => setConfirmDelete(false)}>{t('cancel')}</button>}
              <button className="plain-button" disabled={busy || !!progress} onClick={() => {
                drive.disconnect(); setAccount(''); setSynced(false); setDrive(undefined); setCopies([]); setSelected(''); setSaved(false)
                setDeleted(false); setConfirmDelete(false)
              }}>{t('driveOff')}</button>
            </div>
            {synced && <p role="status">{t('syncDone')}</p>}
            {saved && !synced && <p role="status">{t('driveReady')}</p>}
            {deleted && <p role="status">{t('driveDeleted')}</p>}
          </>}
        </>}
      </div>
      {error && <p className="notice" role="alert">{error}</p>}
    </section>
  )
}
