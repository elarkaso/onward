import { defineConfig, devices } from '@playwright/test';

/**
 * E2E testy toků z kap. 4.2 vize. Spouští vlastní API (port 3100) nad
 * oddělenou databází `onward_e2e` a Vite (port 5174), vývojová data nechá být.
 * Předpoklad: `npm run secrets` a běží MongoDB z `npm run db:up`.
 * TS8: připojení jako uživatel `onward`; heslo doplní API ze secrets/mongo_api_password
 * (config.js), a vývojová `db:up` mu proto dává právo zápisu i na `onward_e2e` (compose.dev.yaml).
 */
const E2E_MONGO =
  'mongodb://onward@localhost:27017/onward_e2e?directConnection=true&authSource=admin';
const E2E_API = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: 'e2e',
  // TS16: smoke test produkčního stacku má vlastní konfiguraci (playwright.smoke.config.js).
  testIgnore: 'smoke/**',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // V CI navíc HTML report (artefakt při selhání) a zákaz zapomenutého test.only.
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  globalSetup: './e2e/global-setup.js',
  use: {
    baseURL: 'http://localhost:5174',
    locale: 'cs-CZ',
    timezoneId: 'Europe/Prague',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      grepInvert: /@mobile|@pwa/,
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } },
      grep: /@mobile/,
    },
    {
      // N7: produkční build se service workerem (ve vývojovém serveru SW neběží).
      name: 'pwa',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        baseURL: 'http://localhost:5175',
        serviceWorkers: 'allow',
      },
      grep: /@pwa/,
    },
  ],
  webServer: [
    {
      command: 'node apps/api/src/server.js',
      // Testy se přihlašují opakovaně ze stejné IP a všechny sdílí jeden účet, limity se proto zvedají.
      env: {
        MONGO_URL: E2E_MONGO,
        HOST: '127.0.0.1',
        PORT: '3100',
        LOG_LEVEL: 'warn',
        LOGIN_RATE_LIMIT: '1000',
        REGISTER_RATE_LIMIT: '1000',
        USER_RATE_LIMIT: '100000',
        // TS4: výchozí je zavřená registrace; E2E registraci testuje (accounts.spec.js).
        REGISTRATION: 'open',
      },
      url: `${E2E_API}/api/health`,
      reuseExistingServer: false,
    },
    {
      // TS32: `localhost` může Node vyhodnotit jako ::1, ale bezpečnostní test potřebuje i IPv4.
      command: 'npm run dev -w apps/web -- --host 127.0.0.1 --port 5174 --strictPort --bypass-lock',
      env: { API_URL: E2E_API },
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: false,
    },
    {
      command:
        'npm run build -w apps/web && npm run preview -w apps/web -- --host 127.0.0.1 --port 5175 --strictPort',
      env: { API_URL: E2E_API },
      url: 'http://127.0.0.1:5175',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
