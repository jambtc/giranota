import { useState } from 'react'
import { t } from './messages'

export function ImportMusic({ busy, first = false, primary = true, onFiles, onFolder, onLink }: {
  busy: boolean
  first?: boolean
  primary?: boolean
  onFiles: () => void
  onFolder: () => void
  onLink: () => void
}) {
  const [open, setOpen] = useState(false)

  function choose(action: () => void) {
    setOpen(false)
    action()
  }

  return (
    <div className="import-music">
      <button type="button" className={primary ? 'primary-button' : 'plain-button'} aria-expanded={open}
        aria-label={first ? t('firstImport') + ' · ' + t('importMusic') : undefined}
        disabled={busy} onClick={() => setOpen(current => !current)}>{t(first ? 'firstImport' : 'importMusic')}</button>
      {open && <div className="import-choices" role="group" aria-label={t('importMusic')}>
        <button type="button" className="plain-button" disabled={busy} onClick={() => choose(onFiles)}>{t('importFiles')}</button>
        <button type="button" className="plain-button" disabled={busy} onClick={() => choose(onFolder)}>{t('importFolder')}</button>
        <button type="button" className="plain-button" disabled={busy} onClick={() => choose(onLink)}>{t('importLink')}</button>
      </div>}
    </div>
  )
}
