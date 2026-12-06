import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

/**
 * TS16: smoke test produkčního stacku (`npm run smoke`, `playwright.smoke.config.js`). Ověřuje,
 * co E2E nad Vite a `node` nevidí: Caddyfile (směrování, `try_files`, hlavičky, komprese),
 * sestavené image (Caddy jako uživatel 10001, API s produkčními závislostmi), TRUST_PROXY
 * a kontrolu cizího původu (TS9) za Caddy, přihlášení a start aplikace bez sítě (service worker).
 */
const EMAIL = process.env.SMOKE_EMAIL ?? 'smoke@onward.local';
const PASSWORD = process.env.SMOKE_PASSWORD ?? 'smoke-onward-2026';
const PROJECT = process.env.SMOKE_PROJECT;

/** `docker compose` stacku, který spustil scripts/smoke.sh. */
const compose = (...args) => {
  if (!PROJECT) throw new Error('Spusťte test přes npm run smoke.');
  return execFileSync(
    'docker',
    ['compose', '--env-file', '/dev/null', '-f', 'compose.yaml', '-p', PROJECT, ...args],
    { encoding: 'utf8' },
  );
};

async function login(page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(EMAIL);
  await page.getByLabel('Heslo').fill(PASSWORD);
  await page.getByLabel('Heslo').press('Enter');
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
}

test('Caddy: bezpečnostní hlavičky, bez HSTS na localhost, cache a komprese statiky', async ({
  request,
}) => {
  const index = await request.get('/');
  expect(index.status()).toBe(200);
  const headers = index.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).not.toContain('unsafe-');
  expect(headers).toMatchObject({
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
  });
  expect(headers['strict-transport-security']).toBeUndefined();

  const sw = await request.get('/sw.js');
  expect(sw.headers()['cache-control']).toBe('no-cache');

  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await index.text())?.[1];
  expect(script).toBeTruthy();
  const asset = await request.get(script, { headers: { 'accept-encoding': 'gzip' } });
  expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(asset.headers()['content-encoding']).toBe('gzip');
});

test('Caddy: /api/* jde do API, ostatní cesty na index.html (try_files)', async ({ request }) => {
  expect(await (await request.get('/api/health')).json()).toEqual({ ok: true });

  const missing = await request.get('/api/neexistuje');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).toContain('application/problem+json');

  const deep = await request.get('/p/00000000-0000-4000-8000-000000000000');
  expect(deep.status()).toBe(200);
  expect(deep.headers()['content-type']).toContain('text/html');
  expect(await deep.text()).toContain('<div id="root">');
});

test('TS39 za Caddy: účty, relace a chybové odpovědi se nesmí ukládat do HTTP cache', async ({
  request,
}) => {
  const anonymous = await request.get('/api/projects');
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()['cache-control']).toBe('no-store');
  const login = await request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
  });
  expect(login.ok()).toBe(true);
  expect(login.headers()['cache-control']).toBe('no-store');
  for (const path of ['/api/auth/me', '/api/auth/sessions', '/api/projects', '/api/export']) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    expect(response.headers()['cache-control']).toBe('no-store');
  }
  const missing = await request.get('/api');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['cache-control']).toBe('no-store');
});

test('TS9 za Caddy: změna z cizího webu 403, z vlastního původu (Origin = Host) projde', async ({
  request,
}) => {
  const login = (headers) =>
    request.post('/api/auth/login', { data: { email: EMAIL, password: PASSWORD }, headers });
  const cross = await login({ 'sec-fetch-site': 'cross-site' });
  expect(cross.status()).toBe(403);
  expect((await cross.json()).code).toBe('CROSS_SITE');
  expect((await login({ origin: 'https://evil.example' })).status()).toBe(403);
  // Caddy předává původní Host, takže `Origin` aplikace sedí i za proxy.
  expect((await login({ origin: 'https://localhost' })).status()).toBe(200);
});

test('TRUST_PROXY: API vidí adresu klienta, ne adresu Caddy (auditní log TS12)', async ({
  request,
}) => {
  const res = await request.post('/api/auth/login', {
    data: { email: 'nikdo@onward.local', password: 'spatne-heslo' },
  });
  expect(res.status()).toBe(401);

  const caddy = compose('ps', '-q', 'web').trim();
  const caddyIps = execFileSync(
    'docker',
    ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}', caddy],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\s+/);
  await expect
    .poll(
      () =>
        compose('logs', '--no-log-prefix', 'api')
          .split('\n')
          .filter((line) => line.includes('"event":"auth.login_failed"')).length,
    )
    .toBeGreaterThan(0);
  const failed = compose('logs', '--no-log-prefix', 'api')
    .split('\n')
    .filter((line) => line.includes('"event":"auth.login_failed"'))
    .map((line) => JSON.parse(line))
    .at(-1);
  expect(failed.ip).toBeTruthy();
  expect(caddyIps).not.toContain(failed.ip.replace(/^::ffff:/, ''));
  expect(JSON.stringify(failed)).not.toContain('nikdo@onward.local');
});

test('přihlášení v prohlížeči, CSP bez porušení a start aplikace bez sítě', async ({
  page,
  context,
}) => {
  const violations = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  await login(page);
  expect(await context.cookies()).toContainEqual(
    expect.objectContaining({
      name: '__Host-onward_session',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
    }),
  );

  // Service worker převezme stránku po prvním obnovení; cache se uloží s krátkým zpožděním.
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  await page.waitForTimeout(1500);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Jste offline' })).toBeVisible();
  await context.setOffline(false);

  expect(violations).toEqual([]);
});
