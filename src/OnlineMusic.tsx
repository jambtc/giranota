import { useEffect, useState } from 'react'
import type { MusicLink } from './links'
import { language, t } from './messages'

export function OnlineMusic({ link }: { link: MusicLink }) {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  const embedUrl = link.provider === 'youtube'
    ? `${link.embedUrl}?cc_load_policy=1&cc_lang_pref=${language}&playsinline=1`
    : link.embedUrl

  return (
    <section className="online-music" aria-label={t('onlinePlayer')}>
      {online ? (
        <iframe key={link.embedUrl} className={link.provider === 'youtube' ? 'youtube-player' : 'spotify-player'}
          src={embedUrl} title={t(link.provider === 'youtube' ? 'youtubePlayer' : 'spotifyPlayer')}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen />
      ) : (
        <div className={link.provider === 'youtube' ? 'offline-player youtube-player' : 'offline-player spotify-player'} role="status">
          <span className="unavailable-symbol" aria-hidden="true" />
          <p>{t('offlineLink')}</p>
        </div>
      )}
      <p>{t('playerFallback')}</p>
      <a className="plain-button external-link" href={link.url} target="_blank" rel="noopener noreferrer">
        {t(link.provider === 'youtube' ? 'openYoutube' : 'openSpotify')}
      </a>
    </section>
  )
}
