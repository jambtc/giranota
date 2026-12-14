import { t } from './messages'

export function Privacy() {
  const sections = [
    ['privacyOwner', 'privacyContact'],
    ['privacyLocal', 'privacyLibrary', 'privacyZip'],
    ['privacyNetwork', 'privacyHosting', 'privacyBasis', 'privacyRetention', 'privacyTransfers', 'privacyAds'],
    ['privacyGoogle', 'privacyAccess', 'privacyCopies', 'privacyDelete'],
    ['privacyMedia', 'privacyPlayers'],
    ['privacyRights', 'privacyRequests'],
  ] as const
  return <main className="privacy-page">
    <a href="/">← GiraNota</a>
    <h1>{t('privacyTitle')}</h1>
    <p>{t('privacyUpdated')}</p>
    {sections.map(([title, ...paragraphs]) => <section key={title}>
      <h2>{t(title)}</h2>
      {paragraphs.map(key => <p key={key}>{t(key)}</p>)}
    </section>)}
    <nav aria-label={t('privacyLinks')}>
      <a href="https://policies.google.com/privacy">Google / YouTube</a>
      <a href="https://www.spotify.com/legal/privacy-policy/">Spotify</a>
      <a href="https://www.garanteprivacy.it/">Garante Privacy</a>
    </nav>
  </main>
}
