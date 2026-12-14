const scope = 'https://www.googleapis.com/auth/drive.appdata'
const api = 'https://www.googleapis.com'
const files = api + '/drive/v3/files'
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
export const configured = typeof clientId === 'string' && /^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)

export class DriveError extends Error {
  constructor(readonly reason: 'driveDisabled' | 'driveConsent' | 'drivePopup' | 'driveExpired' |
    'driveHttp' | 'driveNetwork' | 'driveQuota' | 'driveLogin' | 'driveScript' | 'driveSessionUrl',
    readonly status = 0, readonly operation: 'driveAccount' | 'driveList' | 'driveUpload' | 'driveDownload' = 'driveAccount') {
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

export type Snapshot = { id: string; createdTime: string; size: string }
const validId = /^[a-zA-Z0-9_-]{1,256}$/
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
      : init.method ? 'driveUpload' : endpoint.searchParams.has('alt') ? 'driveDownload' : 'driveList'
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
      fields: 'files(id,createdTime,size)', orderBy: 'createdTime desc', pageSize: '30' })
    const { files: copies } = await (await this.request(files + '?' + params, signal)).json()
    if (!Array.isArray(copies)) throw new Error('Invalid list')
    return (copies as Snapshot[]).filter(file => validId.test(file.id) && Number.isFinite(Date.parse(file.createdTime))
      && Number.isSafeInteger(Number(file.size)) && Number(file.size) > 0)
  }

  async save(blob: Blob, signal: AbortSignal) {
    const start = await this.request(api + '/upload/drive/v3/files?uploadType=resumable', signal, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/zip',
        'X-Upload-Content-Length': String(blob.size) },
      body: JSON.stringify({ name: 'GiraNota.zip', parents: ['appDataFolder'] }),
    })
    const location = start.headers.get('Location')
    if (!location || !location.startsWith(api + '/upload/drive/v3/files?')) throw new DriveError('driveSessionUrl')
    await this.request(location, signal, { method: 'PUT', body: blob })
  }

  async read(copy: Snapshot, signal: AbortSignal) {
    if (!validId.test(copy.id)) throw new Error('Invalid backup')
    const response = await this.request(files + '/' + copy.id + '?alt=media', signal)
    const blob = await response.blob()
    if (blob.size !== Number(copy.size)) throw new Error('Incomplete backup')
    return blob
  }
}
