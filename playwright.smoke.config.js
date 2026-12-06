import { defineConfig, devices } from '@playwright/test';

/**
 * TS16: smoke test produkčního stacku. Testy běží proti `https://localhost` z `docker compose`
 * (Caddy, sestavené image, MongoDB s přihlášením), ne proti Vite a `node` jako E2E.
 * Stack spouští a uklízí `scripts/smoke.sh` (`npm run smoke`), který předá i účet a projekt compose.
 * Caddy pro `localhost` podepisuje certifikát vlastní (interní) certifikační autoritou.
 */
export default defineConfig({
  testDir: 'e2e/smoke',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-smoke' }]]
    : [['list']],
  outputDir: 'test-results-smoke',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.SMOKE_URL ?? 'https://localhost',
    ignoreHTTPSErrors: true,
    // Service worker se z certifikátu interní CA jinak nezaregistruje (chyba SSL při stažení sw.js).
    launchOptions: { args: ['--ignore-certificate-errors'] },
    serviceWorkers: 'allow',
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    trace: 'retain-on-failure',
  },
});
