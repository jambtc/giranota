import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Privacy } from './Privacy'
import { language, t } from './messages'
import './styles.css'

document.documentElement.lang = language
const privacy = ['/privacy', '/privacy/'].includes(location.pathname)
if (privacy) document.title = t('privacyTitle') + ' · GiraNota'
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {privacy ? <Privacy /> : <App />}
  </StrictMode>,
)
