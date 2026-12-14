import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

const packageInfo = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// Optional overrides for a fixed local port or a reverse proxy hostname.
const port = Number(process.env.GIRANOTA_PORT) || undefined
const allowedHosts = process.env.GIRANOTA_ALLOWED_HOSTS?.split(',').map(host => host.trim()).filter(Boolean)
const localServer = {
  host: '127.0.0.1',
  ...(port ? { port, strictPort: true } : {}),
  ...(allowedHosts?.length ? { allowedHosts } : {}),
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(packageInfo.version) },
  server: localServer,
  preview: localServer,
  plugins: [
    VitePWA({
      registerType: 'prompt',
      manifest: {
        id: '/',
        name: 'GiraNota',
        short_name: 'GiraNota',
        description: 'Offline sheet music reader',
        start_url: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#f6f5ee',
        background_color: '#f6f5ee',
        icons: [
          { src: '/icons/giranota-round-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/giranota-round-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/giranota-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,mjs,css,png,bcmap,pfb,ttf,otf,wasm,icc,pdf,mxl,mid,kar,sf2,txt}'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
      },
    }),
  ],
})
