import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';
import { BACKUP_MEDIA_TYPE } from '@onward/domain';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { SseConnection } from '../src/events/sse.js';
import { Client, testDbUrl, useApp, uuid } from './helpers.js';

const sessionKey = randomBytes(32);
const ctx = useApp({
  sessionKey,
  registration: 'open',
  events: { heartbeatMs: 60, revalidateMs: 150, maxPerSession: 3 },
});
const PASSWORD = 'heslo-123';

/** Aplikace, která opravdu poslouchá (SSE nejde přes `inject`). */
async function listen(app) {
  await app.listen({ host: '127.0.0.1', port: 0 });
  return `http://127.0.0.1:${app.server.address().port}`;
}

let baseUrl;
async function base() {
  baseUrl ??= await listen(ctx.app);
  return baseUrl;
}

/** Chybová odpověď (`application/problem+json`) otevřeného pokusu o stream. */
const problem = async (stream) => /** @type {any} */ (await stream.res.json());

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Otevře `GET /api/events` a skládá SSE zprávy. `frames` obsahuje jen zprávy s `event:`,
 * `raw` všechno včetně komentářů (`: ping`).
 */
async function openStream(url, client, headers = {}) {
  const abort = new AbortController();
  const res = await fetch(`${url}/api/events`, {
    headers: { cookie: client.cookie, accept: 'text/event-stream', ...headers },
    signal: abort.signal,
  });
  const stream = { res, frames: [], raw: '', ended: false, abort, cursor: 0 };
  if (!res.ok) {
    stream.ended = true;
    return stream;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  stream.done = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        stream.raw += decoder.decode(value, { stream: true });
        const blocks = stream.raw.split('\n\n');
        const complete = blocks.slice(0, -1).length;
        stream.frames = blocks
          .slice(0, complete)
          .map((block) => {
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            return event ? { event, data: JSON.parse(data) } : null;
          })
          .filter(Boolean);
      }
    } catch {
      // zrušeno klientem nebo přerušeno serverem
    }
    stream.ended = true;
  })();
  /** Další zpráva, kterou si test ještě nevyzvedl. */
  stream.next = async (timeout = 3000) => {
    const until = Date.now() + timeout;
    while (stream.frames.length <= stream.cursor) {
      if (stream.ended || Date.now() > until) return null;
      await sleep(10);
    }
    return stream.frames[stream.cursor++];
  };
  /** Do `ms` nesmí přijít žádná další zpráva. */
  stream.quiet = async (ms = 300) => {
    await sleep(ms);
    return stream.frames.length === stream.cursor;
  };
  stream.close = async () => {
    abort.abort();
    await stream.done;
  };
  stream.waitEnded = async (timeout = 3000) => {
    const until = Date.now() + timeout;
    while (!stream.ended && Date.now() < until) await sleep(10);
    return stream.ended;
  };
  return stream;
}

const open = async (client, headers) => openStream(await base(), client, headers);

/** Přihlásí další zařízení téhož účtu. */
async function device(email) {
  const client = new Client(ctx.app);
  const res = await client.post('/api/auth/login', { email, password: PASSWORD });
  expect(res.statusCode).toBe(200);
  return client;
}

async function account() {
  const email = `${uuid()}@test.cz`;
  const client = await ctx.signUp(email, PASSWORD);
  return { email, client };
}

/** Změna s hlavičkou zařízení a případně dalšími. */
const write = (client, method, url, payload, headers = {}) =>
  ctx.app.inject({
    method,
    url,
    payload,
    headers: { cookie: client.cookie, ...headers },
  });

/** Spojení musí skončit zprávou `session-revoked` a pak se zavřít. */
async function expectRevoked(stream) {
  expect(await stream.next()).toEqual({ event: 'session-revoked', data: {} });
  expect(await stream.waitEnded()).toBe(true);
}

/** Odpověď, ze které nikdo nečte: data zůstávají ve frontě (`writableLength`). */
function unreadResponse() {
  const raw = /** @type {any} */ (new PassThrough({ highWaterMark: 16 }));
  raw.writeHead = () => {};
  return raw;
}

const CLIENT_A = '7b0a9a54-4b3a-4a52-9d1f-0f0d6a5c9e11';

describe('GET /api/events: spojení (N18)', () => {
  it('SSE odpověď bez kompresí a cache, i když klient nabízí gzip', async () => {
    const { client } = await account();
    const stream = await open(client, { 'accept-encoding': 'gzip, br, zstd' });
    expect(stream.res.status).toBe(200);
    expect(stream.res.headers.get('content-type')).toBe('text/event-stream');
    expect(stream.res.headers.get('cache-control')).toBe('no-store');
    expect(stream.res.headers.get('content-encoding')).toBeNull();
    expect(stream.res.headers.get('content-length')).toBeNull();
    await sleep(100);
    // Úvod se odešle hned (prohlížeč dostane `open`), pak následuje srdeční tep.
    expect(stream.raw).toContain('retry: 5000');
    await expect.poll(() => stream.raw).toContain(': ping');
    await stream.close();
  });

  it('bez přihlášení 401, odvolaná cookie SESSION_REVOKED', async () => {
    const anonymous = await open(new Client(ctx.app));
    expect(anonymous.res.status).toBe(401);
    const { client } = await account();
    const copy = client.cookie;
    await client.post('/api/auth/logout');
    const stale = await open(client, { cookie: copy });
    expect(stale.res.status).toBe(401);
    expect((await problem(stale)).code).toBe('SESSION_REVOKED');
  });

  it('cizí původ (Sec-Fetch-Site, Origin) stream neotevře, vlastní ano', async () => {
    const { client } = await account();
    const url = await base();
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'same-origin', origin: 'https://evil.example' },
    ]) {
      const stream = await openStream(url, client, headers);
      expect(stream.res.status, JSON.stringify(headers)).toBe(403);
      expect((await problem(stream)).code).toBe('CROSS_SITE');
    }
    const own = await openStream(url, client, {
      'sec-fetch-site': 'same-origin',
      origin: url,
    });
    expect(own.res.status).toBe(200);
    await own.close();
  });

  it('počet spojení jednoho přihlášení je omezený a uvolněné místo jde znovu použít', async () => {
    const { client } = await account();
    const streams = [await open(client), await open(client), await open(client)];
    for (const s of streams) expect(s.res.status).toBe(200);
    const refused = await open(client);
    expect(refused.res.status).toBe(429);
    expect(refused.res.headers.get('retry-after')).toBeTruthy();
    expect((await problem(refused)).code).toBe('RATE_LIMITED');
    // Jiné přihlášení téhož účtu má vlastní limit.
    const other = await device((await client.get('/api/auth/me')).data.user.email);
    const second = await open(other);
    expect(second.res.status).toBe(200);

    await streams[0].close();
    await expect
      .poll(async () => {
        const again = await open(client);
        if (again.res.status === 200) await again.close();
        return again.res.status;
      })
      .toBe(200);
    await second.close();
    for (const s of streams.slice(1)) await s.close();
  });
});

describe('GET /api/events: změny dat (N18)', () => {
  it('příkaz oznámí až potvrzenou změnu: projekty, rev, opId a zařízení', async () => {
    const { client } = await account();
    const stream = await open(client);
    const { id, sectionId, res: made } = await client.createProject('Byt');
    const created = await stream.next();
    expect(created.event).toBe('change');
    expect(created.data).toEqual({
      projectIds: [id],
      rev: made.json().rev,
      opId: made.json().opId,
      clientId: null,
    });
    expect(made.json().rev[id]).toBeGreaterThanOrEqual(1);

    const taskId = uuid();
    const res = await write(
      client,
      'POST',
      '/api/tasks',
      { id: taskId, sectionId, parentId: null, title: 'Dlažba' },
      { 'x-onward-client-id': CLIENT_A.toUpperCase() },
    );
    expect(res.statusCode).toBe(200);
    const { opId, rev } = res.json();
    const change = await stream.next();
    expect(change.data).toEqual({ projectIds: [id], rev, opId, clientId: CLIENT_A });
    // Událost přišla až po potvrzení: čtení ji už vidí.
    const stored = await client.project(id);
    expect(stored.project.rev).toBe(rev[id]);
    expect(stored.tasks.map((t) => t.title)).toEqual(['Dlažba']);
    await stream.close();
  });

  it('chybná hlavička zařízení se ignoruje a změna projde', async () => {
    const { client } = await account();
    const stream = await open(client);
    const res = await write(
      client,
      'POST',
      '/api/projects',
      { id: uuid(), name: 'X', sections: [{ id: uuid(), name: 'Úkoly' }] },
      { 'x-onward-client-id': 'neni-uuid' },
    );
    expect(res.statusCode).toBe(200);
    expect((await stream.next()).data.clientId).toBeNull();
    await stream.close();
  });

  it('opakování se stejným klíčem, idempotentní vytvoření, neplatný a nulový příkaz nic neoznámí', async () => {
    const { client } = await account();
    const { id, sectionId } = await client.createProject('Byt');
    const stream = await open(client);
    const taskId = uuid();
    const body = { id: taskId, sectionId, parentId: null, title: 'Jednou' };
    const key = { 'idempotency-key': `${Date.now()}:${uuid()}` };
    expect((await write(client, 'POST', '/api/tasks', body, key)).statusCode).toBe(200);
    expect((await stream.next()).data.projectIds).toEqual([id]);

    // opakování téhož požadavku (replay potvrzení) a stejné id bez klíče (vrací existující)
    const replay = await write(client, 'POST', '/api/tasks', body, key);
    expect(replay.json().replayed).toBe(true);
    expect((await write(client, 'POST', '/api/tasks', body)).statusCode).toBe(200);
    // nepovolený zápis (do neexistujícího oddílu) neprojde a nic neoznámí
    expect(
      (await write(client, 'POST', '/api/tasks', { ...body, id: uuid(), sectionId: uuid() }))
        .statusCode,
    ).toBe(404);
    expect(await stream.quiet()).toBe(true);

    // následující skutečná změna je tedy první další zpráva
    await client.createTask(sectionId, 'Další');
    expect((await stream.next()).data.projectIds).toEqual([id]);
    expect(await stream.quiet()).toBe(true);
    await stream.close();
  });

  it('přesun mezi projekty oznámí zdroj i cíl, smazání projektu jeho id bez rev', async () => {
    const { client } = await account();
    const a = await client.createProject('A');
    const b = await client.createProject('B');
    const taskId = await client.createTask(a.sectionId, 'Přesunout');
    const stream = await open(client);

    const moved = await client.post(`/api/tasks/${taskId}/move`, {
      sectionId: b.sectionId,
      parentId: null,
      beforeId: null,
    });
    expect(moved.statusCode).toBe(200);
    const move = (await stream.next()).data;
    expect([...move.projectIds].sort()).toEqual([a.id, b.id].sort());
    expect(Object.keys(move.rev).sort()).toEqual([a.id, b.id].sort());

    const removed = await client.delete(`/api/projects/${a.id}`);
    expect(removed.statusCode).toBe(200);
    const del = (await stream.next()).data;
    expect(del.projectIds).toEqual([a.id]);
    expect(del.rev).toEqual({});
    expect(del.opId).toBe(removed.data.opId);
    await stream.close();
  });

  it('„Zpět“ a obnova z koše oznámí změnu; „Zpět“ má opId null a zařízení, které ho vyvolalo', async () => {
    const { client } = await account();
    const { id, sectionId } = await client.createProject('Byt');
    const taskId = await client.createTask(sectionId, 'Smazat');
    const deleted = await client.delete(`/api/tasks/${taskId}`);
    const stream = await open(client);

    const undo = await write(client, 'POST', `/api/ops/${deleted.data.opId}/undo`, undefined, {
      'x-onward-client-id': CLIENT_A,
    });
    expect(undo.statusCode).toBe(200);
    const undone = (await stream.next()).data;
    expect(undone).toMatchObject({ projectIds: [id], opId: null, clientId: CLIENT_A });
    expect(undone.rev[id]).toBeGreaterThan(1);
    expect((await client.project(id)).tasks).toHaveLength(1);

    // znovu smazat, obnovit z koše a trvale smazat
    const again = await client.delete(`/api/tasks/${taskId}`);
    expect((await stream.next()).data.opId).toBe(again.data.opId);
    const restore = await write(
      client,
      'POST',
      `/api/trash/${again.data.opId}/restore`,
      undefined,
      {
        'x-onward-client-id': CLIENT_A,
      },
    );
    expect(restore.statusCode).toBe(200);
    const restored = (await stream.next()).data;
    expect(restored).toMatchObject({
      projectIds: [id],
      opId: restore.json().opId,
      clientId: CLIENT_A,
    });
    expect(restored.opId).not.toBe(again.data.opId);

    // undo smazání celého projektu (projekt se vrací)
    const removal = await client.delete(`/api/projects/${id}`);
    await stream.next();
    expect((await client.post(`/api/ops/${removal.data.opId}/undo`)).statusCode).toBe(200);
    expect((await stream.next()).data).toMatchObject({ projectIds: [id], opId: null });
    await stream.close();
  });

  it('trvalé smazání z koše oznámí změnu koše bez projektů, prázdné nic', async () => {
    const { client } = await account();
    const { sectionId } = await client.createProject('Byt');
    const taskId = await client.createTask(sectionId, 'Pryč');
    const deleted = await client.delete(`/api/tasks/${taskId}`);
    const stream = await open(client);

    expect(
      (
        await write(client, 'DELETE', `/api/trash/${deleted.data.opId}`, undefined, {
          'x-onward-client-id': CLIENT_A,
        })
      ).statusCode,
    ).toBe(204);
    expect((await stream.next()).data).toEqual({
      projectIds: [],
      rev: {},
      opId: null,
      clientId: CLIENT_A,
    });
    expect((await client.delete('/api/trash')).data).toEqual({ purged: 0 });
    expect(await stream.quiet()).toBe(true);
    await stream.close();
  });

  it('import JSON, CSV i JSONL oznámí nové projekty; „Zpět“ importu jejich zánik', async () => {
    const { client } = await account();
    const { id } = await client.createProject('Byt');
    await client.createTask((await client.project(id)).sections[0]._id, 'Úkol');
    const stream = await open(client);

    const backup = (await client.get('/api/export')).data;
    const json = await write(
      client,
      'POST',
      '/api/import',
      { format: 'json', data: backup },
      { 'x-onward-client-id': CLIENT_A },
    );
    const importedJson = (await stream.next()).data;
    expect(importedJson).toMatchObject({
      projectIds: json.json().projectIds,
      opId: json.json().opId,
      clientId: CLIENT_A,
    });
    expect(importedJson.rev[json.json().projectIds[0]]).toBeGreaterThanOrEqual(1);

    const csv = (await client.get(`/api/projects/${id}/export.csv`)).body;
    const csvImport = await client.post('/api/import', {
      format: 'csv',
      name: 'Kopie',
      content: csv,
    });
    expect((await stream.next()).data).toMatchObject({
      projectIds: csvImport.data.projectIds,
      opId: csvImport.data.opId,
    });

    const jsonl = (await client.get('/api/export?format=jsonl')).body;
    const restored = await write(client, 'POST', '/api/import/backup', jsonl, {
      'content-type': BACKUP_MEDIA_TYPE,
      'x-onward-client-id': CLIENT_A,
    });
    expect(restored.statusCode).toBe(200);
    const { projectIds, opId } = restored.json();
    const imported = (await stream.next()).data;
    expect(imported).toMatchObject({ projectIds, opId, clientId: CLIENT_A });
    expect(imported.rev).toEqual(Object.fromEntries(projectIds.map((p) => [p, 1])));

    const undo = await client.post(`/api/ops/${opId}/undo`);
    expect(undo.statusCode).toBe(200);
    const gone = (await stream.next()).data;
    expect(gone).toMatchObject({ projectIds, rev: {}, opId: null });
    await stream.close();
  });

  it('vlastník vidí jen své změny; všechna jeho zařízení je dostanou', async () => {
    const alice = await account();
    const bob = await account();
    const aliceTablet = await device((await alice.client.get('/api/auth/me')).data.user.email);
    const streams = {
      laptop: await open(alice.client),
      tablet: await open(aliceTablet),
      bob: await open(bob.client),
    };

    const { id } = await alice.client.createProject('Alice');
    for (const name of ['laptop', 'tablet']) {
      expect((await streams[name].next()).data.projectIds).toEqual([id]);
    }
    expect(await streams.bob.quiet()).toBe(true);

    // Bob nemůže měnit cizí projekt; neúspěch nic nerozešle.
    const foreign = await bob.client.post(`/api/projects/${id}/archive`);
    expect(foreign.statusCode).toBe(404);
    const mine = await bob.client.createProject('Bob');
    expect((await streams.bob.next()).data.projectIds).toEqual([mine.id]);
    expect(await streams.laptop.quiet()).toBe(true);
    for (const s of Object.values(streams)) await s.close();
  });
});

describe('GET /api/events: odvolání přihlášení (N18)', () => {
  it('odhlášení ukončí spojení hned a jen toto; jiné zařízení běží dál', async () => {
    const { email, client } = await account();
    const phone = await device(email);
    const mine = await open(client);
    const theirs = await open(phone);
    await client.post('/api/auth/logout');
    await expectRevoked(mine);
    expect(await theirs.quiet()).toBe(true);
    expect(theirs.ended).toBe(false);
    await theirs.close();
  });

  it('odvolání jednoho zařízení ukončí jeho spojení, ostatní zůstanou', async () => {
    const { email, client } = await account();
    const phone = await device(email);
    const own = await open(client);
    const stream = await open(phone);
    const { sessions } = (await client.get('/api/auth/sessions')).data;
    const phoneSession = sessions.find((s) => !s.current);
    expect((await client.delete(`/api/auth/sessions/${phoneSession.id}`)).statusCode).toBe(204);
    await expectRevoked(stream);
    expect(await own.quiet()).toBe(true);
    expect(own.ended).toBe(false);
    await own.close();
  });

  it('„Odhlásit ostatní zařízení“ a změna hesla ukončí cizí spojení, vlastní zůstane', async () => {
    const { email, client } = await account();
    const phone = await device(email);
    const own = await open(client);
    const other = await open(phone);
    expect((await client.post('/api/auth/sessions/revoke')).statusCode).toBe(200);
    await expectRevoked(other);
    expect(await own.quiet()).toBe(true);

    const tablet = await device(email);
    const tabletStream = await open(tablet);
    const changed = await client.post('/api/auth/password', {
      currentPassword: PASSWORD,
      newPassword: 'nove-heslo-zarizeni',
    });
    expect(changed.statusCode).toBe(200);
    await expectRevoked(tabletStream);
    expect(own.ended).toBe(false);
    // Spojení přežilo, a stále dostává změny.
    await client.createProject('Po změně hesla');
    expect((await own.next()).event).toBe('change');
    await own.close();
  });

  it('smazání účtu ukončí všechna spojení účtu', async () => {
    const { email, client } = await account();
    const phone = await device(email);
    const streams = [await open(client), await open(phone)];
    expect((await client.delete('/api/auth/account', { password: PASSWORD })).statusCode).toBe(204);
    for (const s of streams) await expectRevoked(s);
  });

  it('odvolání mimo tento proces (smazání záznamu, verze účtu, vypršení) dožene kontrola do revalidateMs', async () => {
    const { email, client } = await account();
    const db = ctx.mongo.db;
    const user = await db.collection('users').findOne({ email });

    const deleted = await device(email);
    const deletedStream = await open(deleted);
    const expired = await device(email);
    const expiredStream = await open(expired);
    const versioned = await device(email);
    const versionedStream = await open(versioned);
    const keeper = await open(client);

    expect((await client.get('/api/auth/sessions')).data.sessions).toHaveLength(4);
    const docs = await db
      .collection('sessions')
      .find({ userId: user._id })
      .sort({ createdAt: 1 })
      .toArray();
    const [, deletedDoc, expiredDoc, versionedDoc] = docs;
    await db.collection('sessions').deleteOne({ _id: deletedDoc._id });
    await db
      .collection('sessions')
      .updateOne({ _id: expiredDoc._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    // Verze přihlašovacích údajů, jak ji mění CLI (záznam se maže až o chvíli později).
    await db.collection('users').updateOne({ _id: user._id }, { $inc: { credentialVersion: 1 } });
    await db
      .collection('sessions')
      .updateMany(
        { _id: { $ne: versionedDoc._id }, userId: user._id },
        { $inc: { credentialVersion: 1 } },
      );

    for (const s of [deletedStream, expiredStream, versionedStream]) await expectRevoked(s);
    expect(await keeper.quiet()).toBe(true);
    expect(keeper.ended).toBe(false);
    await keeper.close();
  });

  it('změna verze údajů účtu bez smazání záznamů (CLI mezi dvěma kroky): další změna už se nedoručí', async () => {
    const app = await buildApp({
      mongo: ctx.mongo,
      // Časovač kontroly je vypnutý (1 h): zavřít spojení musí kontrola před doručením.
      config: { sessionKey, cookieSecure: false, events: { revalidateMs: 3_600_000 } },
    });
    try {
      const url = await listen(app);
      const { email } = await account();
      const client = new Client(app);
      expect((await client.post('/api/auth/login', { email, password: PASSWORD })).statusCode).toBe(
        200,
      );
      const stream = await openStream(url, client);
      const user = await ctx.mongo.db.collection('users').findOne({ email });
      const event = {
        ownerId: user._id,
        projectIds: [uuid()],
        rev: {},
        opId: null,
        clientId: null,
      };

      app.events.publish(event);
      expect((await stream.next()).event).toBe('change');
      await ctx.mongo.db
        .collection('users')
        .updateOne({ _id: user._id }, { $inc: { credentialVersion: 1 } });
      app.events.publish(event);
      await expectRevoked(stream);
    } finally {
      await app.close();
    }
  });

  it('CLI (create-user) změní heslo a spojení se zavře', async () => {
    const { email, client } = await account();
    const stream = await open(client);
    const cli = fileURLToPath(new URL('../src/cli/create-user.js', import.meta.url));
    await new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [cli, '--email', email],
        { env: { ...process.env, MONGO_URL: testDbUrl(ctx.dbName), MONGO_PASSWORD_FILE: '' } },
        (error) => (error ? reject(error) : resolve(undefined)),
      );
      child.stdin.end('cli-nove-heslo-2026\n');
    });
    await expectRevoked(stream);
  });

  it('odvolání po ověření cookie, ale před registrací spojení zachytí kontrola po registraci', async () => {
    const { client } = await account();
    const { events } = ctx.app;
    const original = events.liveSessions.bind(events);
    // Simulace: přihlášení zmizí v okamžiku, kdy `requireUser` už prošlo.
    events.liveSessions = async (ids) => {
      await ctx.mongo.db.collection('sessions').deleteMany({ _id: { $in: ids } });
      return original(ids);
    };
    try {
      const stream = await open(client);
      expect(stream.res.status).toBe(200);
      await expectRevoked(stream);
    } finally {
      events.liveSessions = original;
    }
    expect(events.size).toBe(0);
  });

  it('cookie, kterou je třeba vyměnit, stream neotevře; běžná odpověď ji vymění', async () => {
    const { client } = await account();
    // Rotace klíče: cookie zašifrovaná dosavadním klíčem dostane v odpovědi novou podobu.
    const rotated = await buildApp({
      mongo: ctx.mongo,
      config: { sessionKey: [randomBytes(32), sessionKey], cookieSecure: false },
    });
    try {
      const rotatedClient = Object.assign(new Client(rotated), { cookie: client.cookie });
      const refreshed = await rotatedClient.get('/api/events');
      expect(refreshed.statusCode).toBe(204);
      expect(rotatedClient.cookie).not.toBe(client.cookie);
      const stream = await openStream(await listen(rotated), rotatedClient);
      expect(stream.res.status).toBe(200);
      await stream.close();
    } finally {
      await rotated.close();
    }
  });
});

describe('GET /api/events: tarif (F1)', () => {
  it('účet free stream neotevře: 403 PLAN_REQUIRED, přihlášení platí dál', async () => {
    const client = await ctx.signUp(undefined, PASSWORD, { plan: 'free' });
    const stream = await open(client);
    expect(stream.res.status).toBe(403);
    expect(await problem(stream)).toMatchObject({
      code: 'PLAN_REQUIRED',
      issues: [{ feature: 'liveSync' }],
    });
    expect(ctx.app.events.size).toBe(0);
    expect((await client.get('/api/auth/me')).statusCode).toBe(200);
  });

  it('konec placeného tarifu zavře spojení zprávou plan-required (ne odhlášením) do revalidateMs', async () => {
    const { email, client } = await account();
    const other = await account();
    const stream = await open(client);
    const keeper = await open(other.client);
    await ctx.mongo.db
      .collection('users')
      .updateOne({ email }, { $set: { plan: 'paid', planUntil: new Date(Date.now() - 1000) } });

    expect(await stream.next()).toEqual({ event: 'plan-required', data: { feature: 'liveSync' } });
    expect(await stream.waitEnded()).toBe(true);
    expect(keeper.ended).toBe(false);
    const me = await client.get('/api/auth/me');
    expect(me.statusCode).toBe(200);
    expect(me.data.user.plan.id).toBe('free');
    await keeper.close();
  });

  it('změna dat účtu, který mezitím ztratil tarif, se nedoručí: spojení skončí plan-required', async () => {
    const app = await buildApp({
      mongo: ctx.mongo,
      // Časovač kontroly je vypnutý (1 h): zavřít spojení musí kontrola před doručením.
      config: { sessionKey, cookieSecure: false, events: { revalidateMs: 3_600_000 } },
    });
    try {
      const url = await listen(app);
      const { email } = await account();
      const client = new Client(app);
      await client.post('/api/auth/login', { email, password: PASSWORD });
      const stream = await openStream(url, client);
      const user = await ctx.mongo.db.collection('users').findOne({ email });
      await ctx.mongo.db.collection('users').updateOne({ email }, { $set: { plan: 'free' } });
      app.events.publish({
        ownerId: user._id,
        projectIds: [uuid()],
        rev: {},
        opId: null,
        clientId: null,
      });
      expect(await stream.next()).toEqual({
        event: 'plan-required',
        data: { feature: 'liveSync' },
      });
      expect(await stream.waitEnded()).toBe(true);
    } finally {
      await app.close();
    }
  });
});

describe('GET /api/events: pomalý klient a konec aplikace (N18)', () => {
  it('spojení, které nečte, se po překročení fronty zahodí a uvolní', async () => {
    const raw = unreadResponse();
    let closed = 0;
    const conn = new SseConnection({
      sessionId: 's',
      ownerId: 'o',
      raw,
      maxBufferedBytes: 200,
      stallMs: 60_000,
    });
    conn.onClose(() => (closed += 1));
    conn.start({});
    for (let i = 0; i < 40; i++) conn.send(`event: change\ndata: ${'x'.repeat(40)}\n\n`);
    expect(closed).toBe(1);
    expect(raw.destroyed).toBe(true);
    conn.send('další');
    expect(closed).toBe(1);
  });

  it('spojení bez odběru dat déle než stallMs se zahodí při srdečním tepu', async () => {
    const raw = unreadResponse();
    let closed = 0;
    const conn = new SseConnection({
      sessionId: 's',
      ownerId: 'o',
      raw,
      maxBufferedBytes: 1e6,
      stallMs: 30,
    });
    conn.onClose(() => (closed += 1));
    conn.send('x'.repeat(64));
    conn.ping();
    expect(closed).toBe(0);
    await sleep(60);
    conn.ping();
    expect(closed).toBe(1);
    expect(raw.destroyed).toBe(true);
  });

  it('app.close() ukončí otevřená spojení rychle a uklidí časovače', async () => {
    const app = await buildApp({
      mongo: ctx.mongo,
      config: { sessionKey, cookieSecure: false, events: { heartbeatMs: 50 } },
    });
    const url = await listen(app);
    const client = new Client(app);
    const email = `${uuid()}@test.cz`;
    await ctx.mongo.db.collection('users').insertOne({
      _id: uuid(),
      email,
      passwordHash: (
        await ctx.mongo.db.collection('users').findOne({}, { projection: { passwordHash: 1 } })
      ).passwordHash,
      opSeq: 0,
      plan: 'paid',
      createdAt: new Date(),
    });
    expect((await client.post('/api/auth/login', { email, password: PASSWORD })).statusCode).toBe(
      200,
    );
    const streams = [await openStream(url, client), await openStream(url, client)];
    expect(app.events.size).toBe(2);

    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(3000);
    for (const s of streams) expect(await s.waitEnded()).toBe(true);
    expect(app.events.size).toBe(0);
  });
});

describe('více instancí API: change stream (N18)', () => {
  const apps = [];
  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  async function loginOn(app, email) {
    const client = new Client(app);
    expect((await client.post('/api/auth/login', { email, password: PASSWORD })).statusCode).toBe(
      200,
    );
    return client;
  }

  async function instance(extra = {}) {
    const app = await buildApp({
      mongo: ctx.mongo,
      // Kontrola platnosti je tu vypnutá (1 h): spojení musí zavřít change stream, ne časovač.
      config: {
        sessionKey,
        cookieSecure: false,
        events: { backend: 'changestream', revalidateMs: 3_600_000, heartbeatMs: 60 },
        ...extra,
      },
    });
    apps.push(app);
    return { app, url: await listen(app) };
  }

  it('změna z jedné instance dojde k zařízením na druhé, každému právě jednou', async () => {
    const a = await instance();
    const b = await instance();
    const { email } = await account();
    const onA = await loginOn(a.app, email);
    const onB = await loginOn(b.app, email);
    const streamA = await openStream(a.url, onA);
    const streamB = await openStream(b.url, onB);
    const stranger = await account();
    const strangerOnB = await loginOn(
      b.app,
      (await stranger.client.get('/api/auth/me')).data.user.email,
    );
    const strangerStream = await openStream(b.url, strangerOnB);

    const { id } = await onA.createProject('Z první instance');
    const [onStreamA, onStreamB] = [await streamA.next(), await streamB.next()];
    expect(onStreamA.data.projectIds).toEqual([id]);
    expect(onStreamB.data).toEqual(onStreamA.data);
    expect(await streamA.quiet()).toBe(true);
    expect(await streamB.quiet()).toBe(true);
    expect(await strangerStream.quiet()).toBe(true);

    // neúspěšný zápis nic nezapíše do fronty ani nerozešle
    expect((await onB.post(`/api/projects/${uuid()}/archive`)).statusCode).toBe(404);
    expect(await streamA.quiet()).toBe(true);

    // „Zpět“ a trvalé smazání z koše jdou stejnou cestou
    const task = await onB.createTask((await onB.project(id)).sections[0]._id, 'T');
    expect((await streamA.next()).data.projectIds).toEqual([id]);
    await streamB.next();
    const deleted = await onB.delete(`/api/tasks/${task}`);
    await streamA.next();
    await streamB.next();
    expect((await onA.post(`/api/ops/${deleted.data.opId}/undo`)).statusCode).toBe(200);
    expect((await streamB.next()).data).toMatchObject({ projectIds: [id], opId: null });
    await Promise.all([streamA.close(), streamB.close(), strangerStream.close()]);
  });

  it('odhlášení na jedné instanci hned zavře spojení na druhé', async () => {
    const a = await instance();
    const b = await instance();
    const { email } = await account();
    const onA = new Client(a.app);
    await onA.post('/api/auth/login', { email, password: PASSWORD });
    const onB = new Client(b.app);
    await onB.post('/api/auth/login', { email, password: PASSWORD });
    const streamB = await openStream(b.url, onB);
    const streamA = await openStream(a.url, onA);

    await onB.post('/api/auth/sessions/revoke');
    expect(await streamA.next()).toEqual({ event: 'session-revoked', data: {} });
    expect(streamB.ended).toBe(false);
    await onA.post('/api/auth/logout').catch(() => {});
    await streamB.close();
  });

  it('smazání záznamu (vypršení TTL, CLI) hned zavře spojení na všech instancích', async () => {
    const a = await instance();
    const { email } = await account();
    const client = new Client(a.app);
    await client.post('/api/auth/login', { email, password: PASSWORD });
    const stream = await openStream(a.url, client);
    const user = await ctx.mongo.db.collection('users').findOne({ email });
    await ctx.mongo.db.collection('sessions').deleteMany({ userId: user._id });
    expect(await stream.next()).toEqual({ event: 'session-revoked', data: {} });
  });

  it('přihlášení nad strop účtu na jedné instanci zavře spojení vyřazeného zařízení na druhé (TS48)', async () => {
    const a = await instance({ maxSessionsPerUser: 2 });
    const b = await instance({ maxSessionsPerUser: 2 });
    const { email } = await account();
    // Strop jsou 2 přihlášení: `account()` jedno založilo, `oldest` druhé, `newer` vyřadí to první.
    const oldest = await loginOn(b.app, email);
    const oldestStream = await openStream(b.url, oldest);
    const newer = await loginOn(b.app, email);
    const newerStream = await openStream(b.url, newer);

    const newest = await loginOn(a.app, email);
    await expectRevoked(oldestStream);
    expect(newerStream.ended).toBe(false);
    expect((await oldest.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    expect((await newest.get('/api/projects')).statusCode).toBe(200);
    await newerStream.close();
  });
});

describe('limity na účet (TS48)', () => {
  const apps = [];
  afterAll(async () => {
    for (const app of apps) await app.close();
  });

  /** Vlastní aplikace s malými mezemi; `inject` ani `fetch` nesdílejí paměť s ostatními testy. */
  async function limited(events, extra = {}) {
    const app = await buildApp({
      mongo: ctx.mongo,
      config: {
        sessionKey,
        cookieSecure: false,
        events: { heartbeatMs: 60, revalidateMs: 3_600_000, ...events },
        ...extra,
      },
    });
    apps.push(app);
    return { app, url: await listen(app) };
  }

  async function login(app, email) {
    const client = new Client(app);
    const res = await client.post('/api/auth/login', { email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    return client;
  }

  const newEmail = async () => {
    const email = `${uuid()}@test.cz`;
    await ctx.signUp(email, PASSWORD);
    return email;
  };

  it('jeden účet nezaplní hub: spojení na vlastníka mají strop, jiný účet se připojí, uvolněné místo jde znovu použít', async () => {
    const { app, url } = await limited({ maxPerOwner: 3, maxPerSession: 2, maxTotal: 6 });
    const greedy = await newEmail();
    const [first, second, third] = [
      await login(app, greedy),
      await login(app, greedy),
      await login(app, greedy),
    ];
    const greedyStreams = [
      await openStream(url, first),
      await openStream(url, first),
      await openStream(url, second),
    ];
    for (const s of greedyStreams) expect(s.res.status).toBe(200);
    expect(
      app.events.ownerSize((await ctx.mongo.db.collection('users').findOne({ email: greedy }))._id),
    ).toBe(3);

    // Strop vlastníka: další přihlášení téhož účtu (a nové spojení) se odmítne.
    const refused = await openStream(url, third);
    expect(refused.res.status).toBe(429);
    expect((await problem(refused)).code).toBe('RATE_LIMITED');
    expect(refused.res.headers.get('retry-after')).toBeTruthy();

    // Jiný účet se připojí, i když první je na stropu; strop jednoho přihlášení platí dál.
    const other = await login(app, await newEmail());
    const otherStreams = [await openStream(url, other), await openStream(url, other)];
    for (const s of otherStreams) expect(s.res.status).toBe(200);
    expect((await openStream(url, other)).res.status).toBe(429);
    // Globální strop platí dál: šesté spojení ještě projde, sedmé ne.
    const sixth = await openStream(url, await login(app, await newEmail()));
    expect(sixth.res.status).toBe(200);
    expect(app.events.size).toBe(6);
    expect((await openStream(url, await login(app, await newEmail()))).res.status).toBe(429);

    // Zavřené spojení uvolní místo vlastníkovi, ne jinému účtu.
    await greedyStreams[0].close();
    await expect
      .poll(async () => {
        const again = await openStream(url, third);
        if (again.res.status === 200) {
          await again.close();
          return again.res.status;
        }
        return again.res.status;
      })
      .toBe(200);
    await Promise.all([...greedyStreams.slice(1), ...otherStreams, sixth].map((s) => s.close()));
    await expect.poll(() => app.events.size).toBe(0);
  });

  it('po zavření všech spojení hub o vlastníkovi nic nedrží', async () => {
    const { app, url } = await limited({ maxPerOwner: 2 });
    const email = await newEmail();
    const user = await ctx.mongo.db.collection('users').findOne({ email });
    const client = await login(app, email);
    for (let round = 0; round < 3; round += 1) {
      const streams = [await openStream(url, client), await openStream(url, client)];
      for (const s of streams) expect(s.res.status).toBe(200);
      expect((await openStream(url, client)).res.status).toBe(429);
      expect(app.events.ownerSize(user._id)).toBe(2);
      await Promise.all(streams.map((s) => s.close()));
      await expect.poll(() => app.events.ownerSize(user._id)).toBe(0);
    }
    expect(app.events.size).toBe(0);
  });

  it('přihlášení nad strop účtu vyřadí nejstarší: jeho spojení skončí, ostatní zařízení i jiný účet běží dál', async () => {
    const { app, url } = await limited({}, { maxSessionsPerUser: 3 });
    const email = await newEmail(); // `signUp` už jedno přihlášení založilo
    const user = await ctx.mongo.db.collection('users').findOne({ email });
    const other = await login(app, await newEmail());
    const otherStream = await openStream(url, other);

    const oldest = await login(app, email);
    const middle = await login(app, email);
    const newer = await login(app, email);
    const streams = [await openStream(url, oldest), await openStream(url, middle)];
    const sessions = ctx.mongo.db.collection('sessions');
    expect(await sessions.countDocuments({ userId: user._id })).toBe(3);
    const oldestId = (await oldest.get('/api/auth/sessions')).data.sessions.find(
      (s) => s.current,
    ).id;
    expect(app.events.sessionSize(oldestId)).toBe(1);

    // Čtvrté přihlášení: nejstarší (`oldest`; „signUp“ přihlášení vypadlo už u třetího) odchází.
    const newest = await login(app, email);
    await expectRevoked(streams[0]);
    expect(app.events.sessionSize(oldestId)).toBe(0);
    expect(streams[1].ended).toBe(false);
    expect(await streams[1].quiet()).toBe(true);
    expect(await sessions.countDocuments({ userId: user._id })).toBe(3);
    expect((await oldest.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    for (const client of [middle, newer, newest]) {
      expect((await client.get('/api/projects')).statusCode).toBe(200);
    }
    // Cizí účet se nedotkl.
    expect(otherStream.ended).toBe(false);
    expect((await other.get('/api/projects')).statusCode).toBe(200);
    await Promise.all([streams[1], otherStream].map((s) => s.close()));
  });
});
