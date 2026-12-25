const scope = 'https://www.googleapis.com/auth/drive.appdata'
const api = 'https://www.googleapis.com'
const files = api + '/drive/v3/files'
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
export const configured = typeof clientId === 'string' && /^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)

export class DriveError extends Error {
  constructor(readonly reason: 'driveDisabled' | 'driveConsent' | 'drivePopup' | 'driveExpired' |
    'driveHttp' | 'driveNetwork' | 'driveQuota' | 'driveLogin' | 'driveScript' | 'driveSessionUrl',
    readonly status = 0, readonly operation: 'driveAccount' | 'driveList' | 'driveUpload' | 'driveDownload' | 'driveRemove' = 'driveAccount') {
    super(reason)
  }
}

type Token = { access_token: string; expires_in: number; scope: string; error?: string }
type Google = { accounts: { oauth2: {
  initTokenClient: (options: {
    client_id: string; scope: string; include_granted_scopes: boolean
    callback: (token: Token) => void; error_callback: (error: { type?: string }) => void
  }) => { requestAccessToken: () => void }
  revoke: (token: string, callback: () => void) => void
} } }
const oauth = () => (window as Window & { google?: Google }).google?.accounts.oauth2

export function loadGoogle() {
  if (oauth()) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = () => oauth() ? resolve() : reject(new DriveError('driveScript'))
    script.onerror = () => { script.remove(); reject(new DriveError('driveScript')) }
    document.head.append(script)
  })
}

export function authorize() {
  return new Promise<Drive>((resolve, reject) => {
    const client = oauth()
    if (!client || !configured) return reject(new DriveError('driveScript'))
    client.initTokenClient({
      client_id: clientId, scope, include_granted_scopes: false,
      callback: result => {
        if (result.error === 'access_denied' || (!result.error && !result.scope?.split(/\s+/).includes(scope))) {
          return reject(new DriveError('driveConsent'))
        }
        if (result.error || !result.access_token || !(result.expires_in > 0)) return reject(new DriveError('driveLogin'))
        resolve(new Drive(result.access_token, Date.now() + result.expires_in * 1000))
      },
      error_callback: error => reject(new DriveError(error.type === 'popup_failed_to_open' ? 'drivePopup' : 'driveLogin')),
    }).requestAccessToken()
  })
}

// One backup as listed to the user: a single file or every part of a split backup.
export type Snapshot = { id: string; createdTime: string; size: number; parts: { id: string; size: number }[] }
type DriveFile = { id: string; createdTime: string; size: string; appProperties?: Record<string, string> }
const validId = /^[a-zA-Z0-9_-]{1,256}$/
const validBackup = /^[A-Za-z0-9_-]{1,128}$/
const sessionKey = 'giranota.drive.session'

export class Drive {
  static forget() {
    try { sessionStorage.removeItem(sessionKey) } catch { /* Storage may be disabled. */ }
  }

  static resume() {
    try {
      const raw = sessionStorage.getItem(sessionKey)
      if (!raw) return
      const saved = JSON.parse(raw)
      if (configured && saved?.client === clientId && typeof saved.token === 'string' && saved.token &&
        Number.isSafeInteger(saved.expires) && saved.expires > Date.now()) {
        return new Drive(saved.token, saved.expires)
      }
    } catch { /* Ignore unavailable or malformed session data. */ }
    Drive.forget()
  }

  remember() {
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({ client: clientId, token: this.token, expires: this.expires }))
    } catch { /* Keep the current in-memory session if storage is disabled. */ }
  }

  constructor(private token: string, private expires: number) {}

  disconnect() {
    Drive.forget()
    const token = this.token
    this.token = ''
    oauth()?.revoke(token, () => {})
  }

  private async request(url: string, signal: AbortSignal, init: RequestInit = {}) {
    if (!this.token || Date.now() >= this.expires) throw new DriveError('driveExpired')
    const endpoint = new URL(url)
    if (endpoint.origin !== api) throw new DriveError('driveSessionUrl')
    const operation = endpoint.pathname.endsWith('/about') ? 'driveAccount'
      : init.method === 'DELETE' ? 'driveRemove' : init.method ? 'driveUpload' : endpoint.searchParams.has('alt') ? 'driveDownload' : 'driveList'
    const response = await fetch(url, { ...init, signal, redirect: 'error', cache: 'no-store',
      headers: { ...init.headers, Authorization: 'Bearer ' + this.token } }).catch(() => {
        signal.throwIfAborted()
        throw new DriveError('driveNetwork', 0, operation)
      })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      const error = body?.error
      const reason = error?.errors?.[0]?.reason
      const detail = Array.isArray(error?.details) && error.details.find((item: { reason?: string }) => item?.reason)?.reason
      if (reason === 'accessNotConfigured' || detail === 'SERVICE_DISABLED') throw new DriveError('driveDisabled')
      if (response.status === 401) throw new DriveError('driveExpired')
      if (reason === 'insufficientPermissions' || detail === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT') throw new DriveError('driveConsent')
      if (reason === 'storageQuotaExceeded') throw new DriveError('driveQuota')
      throw new DriveError('driveHttp', response.status, operation)
    }
    return response
  }

  async account(signal: AbortSignal) {
    const response = await this.request(api + '/drive/v3/about?fields=user(emailAddress,displayName)', signal)
    const user = (await response.json()).user
    const label = user?.emailAddress || user?.displayName
    if (typeof label !== 'string' || !label) throw new DriveError('driveLogin')
    return label
  }

  async list(signal: AbortSignal) {
    const params = new URLSearchParams({ spaces: 'appDataFolder', q: "trashed = false and name = 'GiraNota.zip'",
      fields: 'files(id,createdTime,size,appProperties)', orderBy: 'createdTime desc', pageSize: '1000' })
    const { files: copies } = await (await this.request(files + '?' + params, signal)).json()
    if (!Array.isArray(copies)) throw new Error('Invalid list')
    const snapshots: Snapshot[] = []
    const groups = new Map<string, { createdTime: string; total: number; parts: Map<number, { id: string; size: number }> }>()
    for (const file of copies as DriveFile[]) {
      const size = Number(file.size)
      if (!validId.test(file.id) || !Number.isFinite(Date.parse(file.createdTime)) || !Number.isSafeInteger(size) || size <= 0) continue
      const backup = file.appProperties?.giranotaBackup
      const index = Number(file.appProperties?.giranotaPart)
      const total = Number(file.appProperties?.giranotaParts)
      if (typeof backup !== 'string' || !validBackup.test(backup) || !Number.isInteger(total) || total < 2 || total > 1000 ||
        !Number.isInteger(index) || index < 1 || index > total) {
        snapshots.push({ id: file.id, createdTime: file.createdTime, size, parts: [{ id: file.id, size }] })
        continue
      }
      const group = groups.get(backup) ?? { createdTime: file.createdTime, total, parts: new Map() }
      if (group.total !== total) continue
      if (file.createdTime < group.createdTime) group.createdTime = file.createdTime
      group.parts.set(index, { id: file.id, size })
      groups.set(backup, group)
    }
    // Incomplete uploads stay hidden: they cannot restore the whole backup.
    for (const [backup, group] of groups) {
      if (group.parts.size !== group.total) continue
      const parts = [...group.parts].sort(([a], [b]) => a - b).map(([, part]) => part)
      snapshots.push({ id: 'parts-' + backup, createdTime: group.createdTime, size: parts.reduce((sum, part) => sum + part.size, 0), parts })
    }
    return snapshots.sort((a, b) => b.createdTime.localeCompare(a.createdTime)).slice(0, 30)
  }

  private async upload(blob: Blob, properties: Record<string, string> | undefined, signal: AbortSignal) {
    const start = await this.request(api + '/upload/drive/v3/files?uploadType=resumable', signal, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/zip',
        'X-Upload-Content-Length': String(blob.size) },
      body: JSON.stringify({ name: 'GiraNota.zip', parents: ['appDataFolder'], ...(properties ? { appProperties: properties } : {}) }),
    })
    const location = start.headers.get('Location')
    if (!location || !location.startsWith(api + '/upload/drive/v3/files?')) throw new DriveError('driveSessionUrl')
    const created = await (await this.request(location, signal, { method: 'PUT', body: blob })).json().catch(() => null)
    return typeof created?.id === 'string' && validId.test(created.id) ? created.id as string : undefined
  }

  async save(blobs: Blob[], signal: AbortSignal) {
    const backup = blobs.length > 1 ? crypto.randomUUID() : undefined
    const uploaded: string[] = []
    try {
      for (const [index, blob] of blobs.entries()) {
        const id = await this.upload(blob, backup ? {
          giranotaBackup: backup, giranotaPart: String(index + 1), giranotaParts: String(blobs.length),
        } : undefined, signal)
        if (id) uploaded.push(id)
      }
    } catch (error) {
      // Remove the parts of an interrupted copy; the listing would hide them anyway.
      for (const id of uploaded) {
        await this.request(files + '/' + id, new AbortController().signal, { method: 'DELETE' }).catch(() => undefined)
      }
      throw error
    }
  }

  async read(copy: Snapshot, signal: AbortSignal) {
    const blobs: Blob[] = []
    for (const part of copy.parts) {
      if (!validId.test(part.id)) throw new Error('Invalid backup')
      const blob = await (await this.request(files + '/' + part.id + '?alt=media', signal)).blob()
      if (blob.size !== part.size) throw new Error('Incomplete backup')
      blobs.push(blob)
    }
    return blobs
  }

  async remove(copy: Snapshot, signal: AbortSignal) {
    for (const part of copy.parts) {
      if (!validId.test(part.id)) throw new Error('Invalid backup')
      await this.request(files + '/' + part.id, signal, { method: 'DELETE' })
    }
  }
}
