import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { OWNED_COLLECTIONS } from '../src/routes/auth.js';
import { Client, useApp, uuid } from './helpers.js';

const ctx = useApp({ registration: 'open', registerRateLimit: 100 });

const register = (client, email = `${uuid()}@test.cz`, password = 'dlouhe-heslo', extra = {}) =>
  client.post('/api/auth/register', { email, password, ...extra });

/** Druhá instance API nad stejnou databází s jiným režimem registrace (výchozí `open`). */
async function appWith(config) {
  const app = await buildApp({
    mongo: ctx.mongo,
    config: { sessionKey: randomBytes(32), cookieSecure: false, registration: 'open', ...config },
  });
  return app;
}

describe('registrace (N11)', () => {
  it('založí účet, rovnou přihlásí a nový uživatel začíná bez dat', async () => {
    const client = new Client(ctx.app);
    const res = await register(client, ' Nova@Onward.cz ');
    expect(res.statusCode).toBe(200);
    // F1: nový účet má zkušební dobu placeného tarifu.
    expect(res.data.user).toEqual({
      id: expect.any(String),
      email: 'nova@onward.cz',
      plan: expect.objectContaining({ id: 'paid', trial: true }),
    });
    expect((await client.get('/api/auth/me')).data.user.email).toBe('nova@onward.cz');
    expect((await client.get('/api/projects')).data.projects).toEqual([]);
    expect((await client.get('/api/auth/config')).data).toEqual({
      registration: 'open',
      backupRetentionDays: null,
    });

    // a může se příště přihlásit heslem
    const again = await new Client(ctx.app).post('/api/auth/login', {
      email: 'nova@onward.cz',
      password: 'dlouhe-heslo',
    });
    expect(again.statusCode).toBe(200);
  });

  it('obsazený e-mail = 409 EMAIL_TAKEN, krátké heslo = 400 VALIDATION', async () => {
    const email = `${uuid()}@test.cz`;
    await register(new Client(ctx.app), email);
    const taken = await register(new Client(ctx.app), email.toUpperCase());
    expect(taken.statusCode).toBe(409);
    expect(taken.data.code).toBe('EMAIL_TAKEN');

    const short = await register(new Client(ctx.app), undefined, '1234567');
    expect(short.statusCode).toBe(400);
    expect(short.data.code).toBe('VALIDATION');
  });

  it('účty jsou oddělené: druhý uživatel nevidí ani neupraví data prvního (I8)', async () => {
    const alice = new Client(ctx.app);
    await register(alice);
    const { id } = await alice.createProject('Alenčin');
    const bob = new Client(ctx.app);
    await register(bob);
    expect((await bob.get('/api/projects')).data.projects).toEqual([]);
    expect((await bob.get(`/api/projects/${id}`)).statusCode).toBe(404);
    expect((await bob.patch(`/api/projects/${id}`, { name: 'Bobův' })).statusCode).toBe(404);
    expect((await alice.project(id)).project.name).toBe('Alenčin');
  });

  it('REGISTRATION=closed registraci odmítne, REGISTRATION_CODE vyžaduje kód', async () => {
    const closed = await appWith({ registration: 'closed' });
    const coded = await appWith({ registration: 'code', registrationCode: 'rodina-2026' });
    try {
      expect((await new Client(closed).get('/api/auth/config')).data.registration).toBe('closed');
      const refused = await register(new Client(closed));
      expect(refused.statusCode).toBe(403);
      expect(refused.data.code).toBe('REGISTRATION_CLOSED');
      expect(refused.data.title).toBe('Forbidden');

      expect((await new Client(coded).get('/api/auth/config')).data.registration).toBe('code');
      const noCode = await register(new Client(coded));
      expect(noCode.data.code).toBe('INVALID_CODE');
      const wrong = await register(new Client(coded), undefined, undefined, { code: 'rodina' });
      expect(wrong.statusCode).toBe(403);
      const ok = await register(new Client(coded), undefined, undefined, { code: 'rodina-2026' });
      expect(ok.statusCode).toBe(200);
    } finally {
      await closed.close();
      await coded.close();
    }
  });

  it('omezí počet registrací z jedné IP adresy', async () => {
    const limited = await appWith({ registerRateLimit: 2 });
    try {
      const results = [];
      for (let i = 0; i < 3; i += 1) results.push(await register(new Client(limited)));
      expect(results.map((r) => r.statusCode)).toEqual([200, 200, 429]);
    } finally {
      await limited.close();
    }
  });

  it('bez výslovné volby je registrace zavřená (TS4)', async () => {
    const env = { SESSION_KEY: '00'.repeat(32), MONGO_URL: 'mongodb://127.0.0.1/onward' };
    const mode = (extra) => loadConfig({ ...env, ...extra }).registration;
    expect(mode({})).toBe('closed');
    expect(mode({ REGISTRATION: 'open' })).toBe('open');
    expect(mode({ REGISTRATION_CODE: 'rodina' })).toBe('code');
    expect(mode({ REGISTRATION: 'open', REGISTRATION_CODE: 'rodina' })).toBe('code');
    expect(mode({ REGISTRATION: 'closed', REGISTRATION_CODE: 'rodina' })).toBe('closed');

    // Trasy bez volby (a `code` bez kódu) registraci také odmítnou.
    const unset = await buildApp({
      mongo: ctx.mongo,
      config: { sessionKey: randomBytes(32), cookieSecure: false },
    });
    const codeWithoutCode = await appWith({ registration: 'code', registrationCode: null });
    try {
      for (const app of [unset, codeWithoutCode]) {
        expect((await new Client(app).get('/api/auth/config')).data.registration).toBe('closed');
        const res = await register(new Client(app), undefined, undefined, { code: '' });
        expect(res.data.code).toBe('REGISTRATION_CLOSED');
      }
    } finally {
      await unset.close();
      await codeWithoutCode.close();
    }
  });

  it('odmítne běžné heslo a e-mail jako heslo, i bez ohledu na velikost písmen (TS4)', async () => {
    for (const [email, password] of [
      [`${uuid()}@test.cz`, 'Password1'],
      [`${uuid()}@test.cz`, 'qwertyuiop'],
      ['jan.novak.2026@test.cz', 'Jan.Novak.2026'],
    ]) {
      const res = await register(new Client(ctx.app), email, password);
      expect(res.statusCode, password).toBe(400);
      expect(res.data.code).toBe('WEAK_PASSWORD');
    }

    const email = `${uuid()}@test.cz`;
    const client = new Client(ctx.app);
    await register(client, email, 'dlouhe-heslo');
    const weak = await client.post('/api/auth/password', {
      currentPassword: 'dlouhe-heslo',
      newPassword: 'iloveyou123',
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.data.code).toBe('WEAK_PASSWORD');
    // Heslo se nezměnilo a session platí dál.
    expect((await client.get('/api/auth/me')).statusCode).toBe(200);
  });
});

describe('účet (N11)', () => {
  it('změna hesla: špatné současné heslo = 403 (neodhlásí), jinak odhlásí ostatní zařízení', async () => {
    const email = `${uuid()}@test.cz`;
    const laptop = new Client(ctx.app);
    await register(laptop, email, 'stare-heslo');
    const phone = new Client(ctx.app);
    await phone.post('/api/auth/login', { email, password: 'stare-heslo' });

    const wrong = await laptop.post('/api/auth/password', {
      currentPassword: 'spatne',
      newPassword: 'nove-heslo-123',
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.data.code).toBe('WRONG_PASSWORD');
    expect((await laptop.get('/api/auth/me')).statusCode).toBe(200);

    const changed = await laptop.post('/api/auth/password', {
      currentPassword: 'stare-heslo',
      newPassword: 'nove-heslo-123',
    });
    expect(changed.statusCode).toBe(200);
    expect((await laptop.get('/api/projects')).statusCode).toBe(200);
    const revoked = await phone.get('/api/projects');
    expect(revoked.statusCode).toBe(401);
    // TS3: odvolané přihlášení má vlastní kód; cookie se tím smaže, další požadavek je obyčejná 401.
    expect(revoked.data.code).toBe('SESSION_REVOKED');
    expect((await phone.get('/api/projects')).data.code).toBe('UNAUTHORIZED');

    const old = await new Client(ctx.app).post('/api/auth/login', {
      email,
      password: 'stare-heslo',
    });
    expect(old.statusCode).toBe(401);
    const fresh = await new Client(ctx.app).post('/api/auth/login', {
      email,
      password: 'nove-heslo-123',
    });
    expect(fresh.statusCode).toBe(200);
  });

  it('smazání účtu odstraní všechna data uživatele a jen jeho; e-mail jde znovu použít', async () => {
    const email = `${uuid()}@test.cz`;
    const client = new Client(ctx.app);
    const { data } = await register(client, email, 'heslo-ke-smazani');
    const { id: projectId, sectionId } = await client.createProject('Smazat');
    await client.post('/api/tasks', { id: uuid(), sectionId, title: 'Úkol' });
    const other = new Client(ctx.app);
    await register(other);
    const { id: otherProject } = await other.createProject('Zůstane');

    const wrong = await client.delete('/api/auth/account', { password: 'spatne' });
    expect(wrong.statusCode).toBe(403);

    const deleted = await client.delete('/api/auth/account', { password: 'heslo-ke-smazani' });
    expect(deleted.statusCode).toBe(204);
    const { db } = ctx.mongo;
    for (const name of ['projects', 'sections', 'tasks', 'ops']) {
      expect(await db.collection(name).countDocuments({ ownerId: data.user.id })).toBe(0);
    }
    expect(await db.collection('users').countDocuments({ _id: data.user.id })).toBe(0);
    expect(await db.collection('projects').countDocuments({ _id: projectId })).toBe(0);
    expect((await other.project(otherProject)).project.name).toBe('Zůstane');
    expect((await client.get('/api/auth/me')).statusCode).toBe(401);

    expect((await register(new Client(ctx.app), email)).statusCode).toBe(200);
  });

  it('smazání účtu čte události i ostatní data vlastníka z indexu a cizí nechá (TS52)', async () => {
    const { db } = ctx.mongo;
    const email = `${uuid()}@test.cz`;
    const client = new Client(ctx.app);
    const { data } = await register(client, email, 'heslo-ke-smazani');
    const ownerId = data.user.id;
    const { id: projectId } = await client.createProject('Smazat');
    await client.delete(`/api/projects/${projectId}`);
    const strangers = [uuid(), uuid(), uuid()];
    const expiresAt = new Date(Date.now() + 3_600_000);
    const events = (owner, count) =>
      Array.from({ length: count }, () => ({
        _id: uuid(),
        ownerId: owner,
        projectIds: [],
        expiresAt,
      }));
    await db
      .collection('changeEvents')
      .insertMany([...events(ownerId, 20), ...strangers.flatMap((owner) => events(owner, 50))]);
    await db.collection('opChunks').insertOne({ _id: `${uuid()}:0`, ownerId, expiresAt });

    // Každé `deleteMany` ze smazání účtu hledá podle indexu, ne průchodem celé kolekce.
    /** @type {[string, Record<string, string>][]} */
    const filters = [
      ...OWNED_COLLECTIONS.map(
        (name) => /** @type {[string, Record<string, string>]} */ ([name, { ownerId }]),
      ),
      ['sessions', { userId: ownerId }],
    ];
    for (const [name, q] of filters) {
      const plan = await db.command({
        explain: { delete: name, deletes: [{ q, limit: 0 }] },
        verbosity: 'queryPlanner',
      });
      const text = JSON.stringify(plan.queryPlanner.winningPlan);
      expect(text, name).toContain('IXSCAN');
      expect(text, name).not.toContain('COLLSCAN');
    }

    const deleted = await client.delete('/api/auth/account', { password: 'heslo-ke-smazani' });
    expect(deleted.statusCode).toBe(204);
    for (const name of OWNED_COLLECTIONS) {
      expect(await db.collection(name).countDocuments({ ownerId }), name).toBe(0);
    }
    for (const owner of strangers) {
      expect(await db.collection('changeEvents').countDocuments({ ownerId: owner })).toBe(50);
    }
  });

  it('cookie smazaného účtu neplatí ani na jiném zařízení', async () => {
    const email = `${uuid()}@test.cz`;
    const first = new Client(ctx.app);
    await register(first, email, 'heslo-ke-smazani');
    const second = new Client(ctx.app);
    await second.post('/api/auth/login', { email, password: 'heslo-ke-smazani' });
    await first.delete('/api/auth/account', { password: 'heslo-ke-smazani' });
    const res = await second.get('/api/projects');
    expect(res.statusCode).toBe(401);
    expect(res.data.code).toBe('SESSION_REVOKED');
  });

  it('„Odhlásit ostatní zařízení“ zneplatní ostatní cookie, toto zařízení zůstane', async () => {
    const email = `${uuid()}@test.cz`;
    const laptop = new Client(ctx.app);
    await register(laptop, email, 'heslo-123456');
    const borrowed = new Client(ctx.app);
    await borrowed.post('/api/auth/login', { email, password: 'heslo-123456' });
    expect((await laptop.post('/api/auth/sessions/revoke')).statusCode).toBe(200);
    expect((await laptop.get('/api/projects')).statusCode).toBe(200);
    const res = await borrowed.get('/api/projects');
    expect(res.statusCode).toBe(401);
    expect(res.data.code).toBe('SESSION_REVOKED');
  });

  it('starší session bez verze přihlášení dál platí (účty z doby před N11)', async () => {
    const client = await ctx.signUp();
    expect((await client.get('/api/projects')).statusCode).toBe(200);
  });
});

describe('limity pokusů (N11)', () => {
  const login = (app, email, ip) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'spatne' },
      headers: ip ? { 'x-forwarded-for': ip } : {},
    });

  it('jedna IP nezkusí heslo na neomezeně mnoho e-mailů', async () => {
    const app = await appWith({ loginRateLimit: 2 });
    try {
      const codes = [];
      for (let i = 0; i < 11; i += 1) codes.push((await login(app, `u${i}@test.cz`)).statusCode);
      expect(codes.slice(0, 10).every((code) => code === 401)).toBe(true);
      expect(codes[10]).toBe(429);
    } finally {
      await app.close();
    }
  });

  it('za proxy (TRUST_PROXY) se počítá skutečná IP klienta, ne IP proxy', async () => {
    // inject přichází z 127.0.0.1 = „proxy“
    const app = await appWith({ loginRateLimit: 1, trustProxy: 'loopback' });
    try {
      expect((await login(app, 'a@test.cz', '203.0.113.1')).statusCode).toBe(401);
      expect((await login(app, 'a@test.cz', '203.0.113.1')).statusCode).toBe(429);
      // jiný klient se stejným e-mailem zablokovaný není (útočník nezamkne cizí účet)
      expect((await login(app, 'a@test.cz', '203.0.113.2')).statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
