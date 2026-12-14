export const linkPrefix = 'GNLINK1\n'
export const linkMime = 'application/vnd.giranota.link'

export type MusicLink = {
  provider: 'youtube' | 'spotify'
  url: string
  embedUrl: string
}

export function parseMusicLink(input: string): MusicLink {
  if (input.length > 2000) throw new Error('Invalid music link')
  const url = new URL(input.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Invalid music link')
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  const youtube = ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com']
  if (host === 'youtu.be' || youtube.includes(host)) {
    let id: string | null = null
    if (host === 'youtu.be' && parts.length === 1) id = parts[0]
    else if (parts.length === 1 && parts[0] === 'watch') id = url.searchParams.get('v')
    else if (parts.length === 2 && ['embed', 'shorts', 'live'].includes(parts[0])) id = parts[1]
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('Invalid YouTube video')
    return {
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${id}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    }
  }
  if (host === 'open.spotify.com') {
    if (/^intl-[a-z-]+$/i.test(parts[0] || '') || parts[0] === 'embed') parts.shift()
    const [type, id] = parts
    if (parts.length !== 2 || !['track', 'album', 'playlist', 'artist', 'episode', 'show'].includes(type) ||
      !/^[A-Za-z0-9]{22}$/.test(id || '')) throw new Error('Invalid Spotify content')
    return {
      provider: 'spotify',
      url: `https://open.spotify.com/${type}/${id}`,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}`,
    }
  }
  throw new Error('Unsupported music provider')
}

export function musicLinkBlob(input: string) {
  const link = parseMusicLink(input)
  return new Blob([linkPrefix, link.url], { type: linkMime })
}

export async function readMusicLink(blob: Blob) {
  if (blob.size > 2048) throw new Error('Invalid music link')
  const text = await blob.text()
  if (!text.startsWith(linkPrefix)) throw new Error('Invalid music link')
  return parseMusicLink(text.slice(linkPrefix.length))
}

export async function fetchMusicTitle(input: string, signal: AbortSignal) {
  const link = parseMusicLink(input)
  const endpoint = new URL(link.provider === 'youtube'
    ? 'https://www.youtube.com/oembed' : 'https://open.spotify.com/oembed')
  endpoint.searchParams.set('url', link.url)
  if (link.provider === 'youtube') endpoint.searchParams.set('format', 'json')
  const response = await fetch(endpoint, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json') || !response.body) {
    throw new Error('Title unavailable')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 64 * 1024) {
        await reader.cancel()
        throw new Error('Title response too large')
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } finally {
    reader.releaseLock()
  }
  const metadata: unknown = JSON.parse(text)
  if (!metadata || typeof metadata !== 'object' || !('title' in metadata) || typeof metadata.title !== 'string') {
    throw new Error('Title unavailable')
  }
  const title = metadata.title.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!title) throw new Error('Title unavailable')
  return title
}
