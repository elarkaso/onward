import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import https from 'node:https';
import tls from 'node:tls';
import { expect, test } from '@playwright/test';
import { expectPersisted } from '../persisted-cache.js';

/**
 * TS16: smoke test produkčního stacku (`npm run smoke`, `playwright.smoke.config.js`). Ověřuje,
 * co E2E nad Vite a `node` nevidí: Caddyfile (směrování, `try_files`, hlavičky, komprese),
 * sestavené image (Caddy jako uživatel 10001, API s produkčními závislostmi), TRUST_PROXY
 * a kontrolu cizího původu (TS9) za Caddy, přihlášení a start aplikace bez sítě (service worker).
 * TS45: omezení kontejnerů (`docker inspect` i uvnitř běžících procesů) a časové limity Caddy.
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

  // TS58: HTML, boot.js, service worker a manifest se před použitím vždy ověří.
  expect(headers['cache-control']).toBe('no-cache');
  for (const path of ['/index.html', '/boot.js', '/sw.js', '/manifest.webmanifest']) {
    expect((await request.get(path)).headers()['cache-control'], path).toBe('no-cache');
  }

  const script = /src="(\/assets\/[^"]+\.js)"/.exec(await index.text())?.[1];
  expect(script).toBeTruthy();
  const asset = await request.get(script, { headers: { 'accept-encoding': 'gzip' } });
  expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(asset.headers()['content-encoding']).toBe('gzip');

  // TS58: soubor z /assets, který po nasazení zmizel, je 404 bez ukládání, ne index.html.
  const gone = await request.get('/assets/neexistuje-0000.js');
  expect(gone.status()).toBe(404);
  expect(gone.headers()['cache-control']).toBe('no-store');
  expect(gone.headers()['content-type'] ?? '').not.toContain('text/html');
});

test('Caddy: /api/* jde do API, ostatní cesty na index.html (try_files)', async ({ request }) => {
  expect(await (await request.get('/api/health')).json()).toEqual({ ok: true });

  const missing = await request.get('/api/neexistuje');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).toContain('application/problem+json');

  const deep = await request.get('/p/00000000-0000-4000-8000-000000000000');
  expect(deep.status()).toBe(200);
  expect(deep.headers()['content-type']).toContain('text/html');
  expect(deep.headers()['cache-control']).toBe('no-cache');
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

/**
 * Otevře `GET /api/events` přes Caddy čistým Node HTTPS (Playwright `request` odpověď celou
 * bufferuje, stream by nikdy nedokončil). Vrací hlavičky a průběžně skládané SSE zprávy.
 */
async function openEvents(request, headers = {}) {
  const base = new URL(test.info().project.use.baseURL ?? 'https://localhost');
  const { cookies } = await request.storageState();
  const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const stream = { raw: '', ended: false, frames: [] };
  const response = await new Promise((resolve, reject) => {
    const req = https.get(
      {
        host: base.hostname,
        port: base.port || 443,
        path: '/api/events',
        rejectUnauthorized: false,
        // Bez automatické komprese Node: odpověď se čte přesně tak, jak ji Caddy poslal.
        headers: {
          cookie,
          accept: 'text/event-stream',
          'accept-encoding': 'gzip, zstd',
          ...headers,
        },
      },
      resolve,
    );
    req.on('error', reject);
    stream.destroy = () => req.destroy();
  });
  stream.response = response;
  response.setEncoding('utf8');
  response.on('data', (chunk) => {
    stream.raw += chunk;
    stream.frames = stream.raw
      .split('\n\n')
      // Poslední úsek je nedokončená zpráva.
      .slice(0, -1)
      .map((block) => ({
        event: /^event: (.*)$/m.exec(block)?.[1],
        data: /^data: (.*)$/m.exec(block)?.[1],
      }))
      .filter((frame) => frame.event)
      .map((frame) => ({ event: frame.event, data: JSON.parse(frame.data) }));
  });
  response.on('close', () => {
    stream.ended = true;
  });
  return stream;
}

test('N18 za Caddy: SSE se nekomprimuje ani nebufferuje, změna dorazí hned, odhlášení stream ukončí', async ({
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
  });
  expect(login.ok()).toBe(true);
  const stream = await openEvents(request);
  try {
    expect(stream.response.statusCode).toBe(200);
    expect(stream.response.headers['content-type']).toBe('text/event-stream');
    expect(stream.response.headers['cache-control']).toBe('no-store');
    // I s `Accept-Encoding: gzip` bez komprese (encode by zprávy držel v bufferu).
    expect(stream.response.headers['content-encoding']).toBeUndefined();
    await expect.poll(() => stream.raw, { timeout: 5000 }).toContain('retry:');

    const clientId = randomUUID();
    const projectId = randomUUID();
    const created = await request.post('/api/projects', {
      headers: { 'x-onward-client-id': clientId },
      data: { id: projectId, name: 'Smoke N18', sections: [{ id: randomUUID(), name: 'Úkoly' }] },
    });
    expect(created.ok()).toBe(true);
    const { opId, rev } = await created.json();
    // Zpráva dorazí průběžně (ne až se spojení zavře): rychle, mnohem dřív než srdeční tep.
    await expect.poll(() => stream.frames.length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(stream.frames[0]).toEqual({
      event: 'change',
      data: { projectIds: [projectId], rev, opId, clientId },
    });

    expect((await request.delete(`/api/projects/${projectId}`)).ok()).toBe(true);
    await expect.poll(() => stream.frames.length, { timeout: 5000 }).toBe(2);
    expect(stream.frames[1].data.projectIds).toEqual([projectId]);

    // Odvolání přihlášení spojení ukončí: zpráva a konec odpovědi.
    expect((await request.post('/api/auth/logout')).status()).toBe(204);
    await expect.poll(() => stream.frames.at(-1)?.event, { timeout: 5000 }).toBe('session-revoked');
    await expect.poll(() => stream.ended, { timeout: 5000 }).toBe(true);
  } finally {
    stream.destroy();
  }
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

  // Service worker převezme stránku po prvním obnovení; cache se ukládá s prodlevou (N7, TS36).
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  await expectPersisted(page, [{ key: ['me'] }, { key: ['projects', 'active'] }]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Jste offline' })).toBeVisible();
  await context.setOffline(false);

  expect(violations).toEqual([]);
});

// ---------- TS45: omezení kontejnerů a časové limity ----------

/** Pomocník: výstup příkazu uvnitř služby (i při nenulovém kódu, ten se vrací zvlášť). */
function execIn(service, script) {
  try {
    return { status: 0, out: compose('exec', '-T', service, 'sh', '-c', script) };
  } catch (error) {
    return { status: error.status, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

/** `docker inspect` kontejneru služby (i zastaveného nebo jen vytvořeného). */
function inspect(service) {
  const id = compose('ps', '-a', '-q', service).trim().split('\n')[0];
  expect(id, `kontejner služby ${service}`).toBeTruthy();
  return JSON.parse(execFileSync('docker', ['inspect', id], { encoding: 'utf8' }))[0];
}

const caps = (list) => (list ?? []).map((cap) => cap.replace(/^CAP_/, '')).sort();

test('TS45: každá služba má read-only kořen, cap_drop ALL, no-new-privileges, paměť, pids a tmpfs', () => {
  const uid = process.env.ONWARD_API_UID;
  expect(uid, 'ONWARD_API_UID z scripts/smoke.sh').toBeTruthy();
  const expected = {
    mongo: { capAdd: ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETGID', 'SETUID'], user: '' },
    api: { capAdd: [], user: `${uid}:1000` },
    web: { capAdd: ['NET_BIND_SERVICE'], user: 'caddy:caddy' },
    backup: { capAdd: [], user: `${uid}:1000` },
    'backup-permissions': { capAdd: ['CHOWN'], user: '0:0' },
  };
  for (const [service, { capAdd, user }] of Object.entries(expected)) {
    const { HostConfig: host, Config: config } = inspect(service);
    const label = (what) => `${service}: ${what}`;
    expect(host.ReadonlyRootfs, label('read_only')).toBe(true);
    expect(host.CapDrop, label('cap_drop')).toEqual(['ALL']);
    expect(caps(host.CapAdd), label('cap_add')).toEqual(capAdd);
    expect(host.SecurityOpt, label('no-new-privileges')).toContain('no-new-privileges:true');
    expect(host.Memory, label('mem_limit')).toBeGreaterThan(0);
    expect(host.PidsLimit, label('pids_limit')).toBeGreaterThan(0);
    expect(config.User, label('user')).toBe(user);
    if (service !== 'backup-permissions') {
      expect(host.Tmpfs?.['/tmp'], label('tmpfs /tmp')).toMatch(/(^|,)size=\d+[mg](,|$)/);
    }
  }
  expect(inspect('backup-permissions').HostConfig.NetworkMode).toBe('none');
  // Samotný stack běží s omezeními z compose.yaml (MongoDB a API: paměť, kterou doplňují limity).
  expect(inspect('mongo').Config.Cmd).toContain('--wiredTigerCacheSizeGB');
  expect(inspect('api').HostConfig.Tmpfs['/tmp']).toContain('size=256m');
});

test('TS45: procesy uvnitř běží bez capabilities, mongod i cache jsou omezené, zápis jen do tmpfs', () => {
  const uid = process.env.ONWARD_API_UID;
  for (const service of ['api', 'web']) {
    const state = execIn(service, 'id -u; grep ^CapEff /proc/1/status');
    expect(state.out, service).toContain(service === 'api' ? uid : '10001');
    expect(state.out, service).toMatch(/CapEff:\s0+\s*$/);
    // kořen je read-only, /tmp je zapisovatelný a omezený
    expect(execIn(service, 'touch /ts45-root').status, service).not.toBe(0);
    expect(execIn(service, 'touch /tmp/ts45-tmp && rm /tmp/ts45-tmp').status, service).toBe(0);
  }
  const mongod = execIn('mongo', 'grep -E "^(Uid|CapEff)" /proc/1/status');
  expect(mongod.out).toMatch(/Uid:\s+999\s/);
  expect(mongod.out).toMatch(/CapEff:\s0+\s*$/);
  const cache = execIn(
    'mongo',
    `mongosh --quiet --norc --eval 'const admin = db.getSiblingDB("admin"); admin.auth("root", require("fs").readFileSync("/run/secrets/mongo_root_password", "utf8").trim()); admin.serverStatus().wiredTiger.cache["maximum bytes configured"]'`,
  );
  expect(cache.status, cache.out).toBe(0);
  expect(Number(cache.out.trim())).toBe(512 * 1024 * 1024);
});

const BODY_TIMEOUT_S = Number.parseInt(process.env.CADDY_READ_BODY_TIMEOUT ?? '', 10);

/**
 * Rozpracovaný požadavek přes TLS: pošle `head` a potom každou sekundu jeden bajt `trickle`
 * (pomalý, ale ne nečinný klient). Vrátí, za jak dlouho server spojení ukončil a jaký stavový řádek
 * případně poslal. Po 40 s ho ukončí sám klient a test selže.
 */
function stalledRequest(head, trickle) {
  const base = new URL(test.info().project.use.baseURL ?? 'https://localhost');
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let received = '';
    const socket = tls.connect(
      {
        host: base.hostname,
        port: Number(base.port) || 443,
        servername: base.hostname,
        rejectUnauthorized: false,
      },
      () => socket.write(head),
    );
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => (received += chunk));
    socket.on('error', () => {});
    const drip = setInterval(() => socket.writable && socket.write(trickle), 1000);
    const giveUp = setTimeout(() => {
      socket.destroy();
      reject(new Error('Caddy pomalý požadavek do 40 s neukončil'));
    }, 40_000);
    socket.on('close', () => {
      clearInterval(drip);
      clearTimeout(giveUp);
      resolve({
        seconds: (Date.now() - started) / 1000,
        status: /^HTTP\/1\.1 (\d{3})/.exec(received)?.[1],
      });
    });
  });
}

test('TS45: Caddy ukončí pomalé (po bajtu posílané) tělo požadavku a nic nezpracuje', async ({
  request,
}) => {
  expect(BODY_TIMEOUT_S, 'CADDY_READ_BODY_TIMEOUT z scripts/smoke.sh').toBeGreaterThan(0);
  const { seconds, status } = await stalledRequest(
    'POST /api/auth/login HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n' +
      'Content-Length: 4096\r\n\r\n',
    ' ',
  );
  // Ne dřív než zadaný limit (nejde o okamžité odmítnutí) a dlouho před zadaným stropem testu.
  expect(seconds).toBeGreaterThanOrEqual(BODY_TIMEOUT_S - 1);
  expect(seconds).toBeLessThan(BODY_TIMEOUT_S + 10);
  expect(status === undefined || Number(status) >= 400, `stav ${status}`).toBe(true);
  expect((await request.get('/api/health')).ok()).toBe(true);
});

test('TS45: Caddy ukončí pomalé hlavičky požadavku (read_header 10 s)', async ({ request }) => {
  const { seconds, status } = await stalledRequest(
    'GET /api/health HTTP/1.1\r\nHost: localhost\r\nX-Slow: ',
    'a',
  );
  expect(seconds).toBeGreaterThanOrEqual(8);
  expect(seconds).toBeLessThan(25);
  expect(status === undefined || Number(status) >= 400, `stav ${status}`).toBe(true);
  expect((await request.get('/api/health')).ok()).toBe(true);
});

test('TS45: limit těla se týká příjmu požadavku, stream SSE ho přežije', async ({ request }) => {
  expect(BODY_TIMEOUT_S).toBeGreaterThan(0);
  const login = await request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
  });
  expect(login.ok()).toBe(true);
  const stream = await openEvents(request);
  try {
    expect(stream.response.statusCode).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, (BODY_TIMEOUT_S + 3) * 1000));
    expect(stream.ended).toBe(false);
    expect(stream.raw).toContain('retry:');
  } finally {
    stream.destroy();
  }
});
