import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Privacy } from './Privacy'
import { language, t } from './messages'
import './styles.css'

document.documentElement.lang = language
const privacy = ['/privacy', '/privacy/', '/privacy.html'].includes(location.pathname)
if (privacy) {
  document.title = t('privacyTitle') + ' · GiraNota'
  // Shared links may end in .html: show the notice and keep one address for it.
  if (location.pathname !== '/privacy') history.replaceState(null, '', '/privacy' + location.hash)
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {privacy ? <Privacy /> : <App />}
  </StrictMode>,
)
