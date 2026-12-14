import { defineConfig, devices } from '@playwright/test'

const externalUrl = process.env.GIRANOTA_TEST_URL
const baseURL = externalUrl || 'http://127.0.0.1:4173'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
const allowLocalCertificate = process.env.GIRANOTA_TEST_ALLOW_LOCAL_CA === '1'

export default defineConfig({
  testDir: './tests',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    locale: 'it-IT',
    launchOptions: {
      executablePath,
      args: allowLocalCertificate ? ['--ignore-certificate-errors'] : [],
    },
    ignoreHTTPSErrors: allowLocalCertificate,
  },
  webServer: externalUrl ? undefined : {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
})
