import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Collection } from 'mongodb';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { describeDevice } from '../src/security/device.js';
import { Client, testDbUrl, useApp, uuid } from './helpers.js';

const ctx = useApp({ registration: 'open', registerRateLimit: 100 });

const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

/** Přihlásí účet na „zařízení“ s daným User-Agentem; vrátí klienta s cookie. */
async function device(email, password, userAgent, app = ctx.app) {
  const client = new Client(app);
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
    headers: { 'user-agent': userAgent },
  });
  expect(res.statusCode).toBe(200);
  const cookie = res.cookies.find((c) => c.name === 'onward_session');
  client.cookie = `onward_session=${encodeURIComponent(cookie.value)}`;
  return client;
}

async function account() {
  const email = `${uuid()}@test.cz`;
  const password = 'zarizeni-2026';
  await new Client(ctx.app).post('/api/auth/register', { email, password });
  return { email, password };
}

/** Kopie cookie (útočník, který ji ukradl). */
const copyOf = (client) => Object.assign(new Client(client.app), { cookie: client.cookie });

describe('přihlášená zařízení (TS7)', () => {
  it('odhlášení zneplatní i zkopírovanou cookie', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const stolen = copyOf(laptop);
    expect((await stolen.get('/api/projects')).statusCode).toBe(200);

    expect((await laptop.post('/api/auth/logout')).statusCode).toBe(204);
    const res = await stolen.get('/api/projects');
    expect(res.statusCode).toBe(401);
    expect(res.data.code).toBe('SESSION_REVOKED');
  });

  it('seznam zařízení: toto první, prohlížeč a systém; odhlásit jde jedno zařízení', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const phone = await device(email, password, SAFARI_IPHONE);

    const { sessions } = (await laptop.get('/api/auth/sessions')).data;
    expect(sessions).toHaveLength(3); // + registrace
    expect(sessions[0]).toMatchObject({ current: true, browser: 'Firefox', os: 'Linux' });
    const phoneSession = sessions.find((s) => s.os === 'iOS');
    expect(phoneSession).toMatchObject({ current: false, browser: 'Safari' });
    expect(Date.parse(phoneSession.lastSeenAt)).not.toBeNaN();

    expect((await laptop.delete(`/api/auth/sessions/${phoneSession.id}`)).statusCode).toBe(204);
    expect((await phone.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    expect((await laptop.get('/api/projects')).statusCode).toBe(200);
    expect((await laptop.get('/api/auth/sessions')).data.sessions).toHaveLength(2);
  });

  it('cizí zařízení odhlásit nejde (404), vlastní přihlášení = odhlášení', async () => {
    const alice = await account();
    const bob = await account();
    const aliceLaptop = await device(alice.email, alice.password, FIREFOX_LINUX);
    const bobLaptop = await device(bob.email, bob.password, FIREFOX_LINUX);
    const [bobSession] = (await bobLaptop.get('/api/auth/sessions')).data.sessions;

    const foreign = await aliceLaptop.delete(`/api/auth/sessions/${bobSession.id}`);
    expect(foreign.statusCode).toBe(404);
    expect((await bobLaptop.get('/api/projects')).statusCode).toBe(200);

    const own = await bobLaptop.delete(`/api/auth/sessions/${bobSession.id}`);
    expect(own.statusCode).toBe(204);
    expect((await bobLaptop.get('/api/auth/me')).statusCode).toBe(401);
  });

  it('„Odhlásit ostatní zařízení“ a změna hesla smažou ostatní záznamy, toto zůstane', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const phone = await device(email, password, SAFARI_IPHONE);
    const revoke = await laptop.post('/api/auth/sessions/revoke');
    expect(revoke.data).toEqual({ revoked: 2 }); // telefon + registrace
    expect((await phone.get('/api/projects')).data.code).toBe('SESSION_REVOKED');

    const tablet = await device(email, password, SAFARI_IPHONE);
    const changed = await laptop.post('/api/auth/password', {
      currentPassword: password,
      newPassword: 'nove-heslo-zarizeni',
    });
    expect(changed.statusCode).toBe(200);
    expect((await tablet.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    expect((await laptop.get('/api/auth/sessions')).data.sessions).toHaveLength(1);
  });

  it('smazání účtu smaže i jeho přihlášení', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const { user } = (await laptop.get('/api/auth/me')).data;
    expect((await laptop.delete('/api/auth/account', { password })).statusCode).toBe(204);
    expect(await ctx.mongo.db.collection('sessions').countDocuments({ userId: user.id })).toBe(0);
  });

  it('cookie z doby před TS7 (userId + verze) se vymění za záznam; odvolaná neprojde', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const { user } = (await laptop.get('/api/auth/me')).data;
    const legacy = (sv) =>
      Object.assign(new Client(ctx.app), {
        cookie: `onward_session=${encodeURIComponent(
          ctx.app.encodeSecureSession(ctx.app.createSecureSession({ userId: user.id, sv })),
        )}`,
      });

    const old = legacy(0);
    const res = await old.get('/api/projects');
    expect(res.statusCode).toBe(200);
    // odpověď nese cookie nového formátu: záznam v `sessions`, ne userId
    expect(old.cookie).not.toBe(legacy(0).cookie);
    expect((await old.get('/api/auth/sessions')).data.sessions).toHaveLength(3);

    // „Odhlásit ostatní zařízení“ zvýší verzi: starou cookie už vyměnit nejde
    await laptop.post('/api/auth/sessions/revoke');
    expect((await old.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    expect((await legacy(0).get('/api/projects')).data.code).toBe('SESSION_REVOKED');
    expect((await legacy(1).get('/api/projects')).statusCode).toBe(200);
  });
});

describe('souběh přihlášení a změny hesla (TS37)', () => {
  it.each(['web', 'CLI'])(
    '%s: ověření starého hesla nedovolí ani pozdější přihlášení',
    async (via) => {
      const { email, password } = await account();
      const laptop = await device(email, password, FIREFOX_LINUX);
      const phone = await device(email, password, SAFARI_IPHONE);
      const { user } = (await laptop.get('/api/auth/me')).data;
      const newPassword = 'bezpecne-heslo-pro-novou-verzi';
      const atInsert = Promise.withResolvers();
      const resume = Promise.withResolvers();
      const insertOne = Collection.prototype.insertOne;
      const pause = vi.spyOn(Collection.prototype, 'insertOne').mockImplementation(async function (
        ...args
      ) {
        const [doc] = args;
        if (this.collectionName === 'sessions' && doc.userId === user.id) {
          atInsert.resolve(doc);
          await resume.promise;
        }
        return Reflect.apply(insertOne, this, args);
      });
      const delayed = new Client(ctx.app).post('/api/auth/login', { email, password });
      let lateSession;
      try {
        lateSession = await Promise.race([
          atInsert.promise,
          delayed.then(() => {
            throw new Error('Přihlášení nedošlo k vydání relace.');
          }),
        ]);
        if (via === 'web') {
          const change = await laptop.post('/api/auth/password', {
            currentPassword: password,
            newPassword,
          });
          expect(change.statusCode).toBe(200);
        } else {
          const cli = fileURLToPath(new URL('../src/cli/create-user.js', import.meta.url));
          await new Promise((resolve, reject) => {
            const child = execFile(
              process.execPath,
              [cli, '--email', email],
              {
                env: { ...process.env, MONGO_URL: testDbUrl(ctx.dbName), MONGO_PASSWORD_FILE: '' },
              },
              (error, stdout) => (error ? reject(error) : resolve(stdout)),
            );
            child.stdin.end(`${newPassword}\n`);
          });
        }
      } finally {
        pause.mockRestore();
        resume.resolve(undefined);
        await delayed;
      }
      const login = await delayed;
      expect(login.statusCode).toBe(401);
      expect(login.cookies).toEqual([]);
      expect((await phone.get('/api/auth/me')).data.code).toBe('SESSION_REVOKED');
      const kept = await laptop.get('/api/auth/sessions');
      if (via === 'web') {
        expect(kept.data.sessions).toEqual([expect.objectContaining({ current: true })]);
      } else {
        expect(kept.data.code).toBe('SESSION_REVOKED');
      }

      // Chybějící úklid nebo vložení mezi kontrolou a odpovědí nesmí zpřístupnit data.
      await ctx.mongo.db.collection('sessions').insertOne(lateSession);
      const stale = new Client(ctx.app);
      const cookie = ctx.app.encodeSecureSession(
        ctx.app.createSecureSession({ sid: lateSession._id }),
      );
      stale.cookie = `onward_session=${encodeURIComponent(cookie)}`;
      expect((await stale.get('/api/projects')).data.code).toBe('SESSION_REVOKED');
      const fresh = await device(email, newPassword, FIREFOX_LINUX);
      expect((await fresh.get('/api/auth/me')).data.user).toEqual(user);
    },
  );

  it('ponechá platnou relaci z doby před TS37, i když má účet nenulovou verzi staré cookie', async () => {
    const { email, password } = await account();
    const laptop = await device(email, password, FIREFOX_LINUX);
    const { user } = (await laptop.get('/api/auth/me')).data;
    await ctx.mongo.db
      .collection('users')
      .updateOne({ _id: user.id }, { $set: { sessionVersion: 3 } });
    await ctx.mongo.db
      .collection('sessions')
      .updateMany({ userId: user.id }, { $unset: { credentialVersion: '' } });
    expect((await laptop.get('/api/auth/me')).data.user).toEqual(user);
  });
});

describe('host-only session cookie (TS30)', () => {
  it('přepne platnou relaci bez nového přihlášení a odhlášení zneplatní obě jména', async () => {
    const { email, password } = await account();
    const key = randomBytes(32);
    const makeApp = (cookieSecure, cookieMigrationUntil = 0) =>
      buildApp({
        mongo: ctx.mongo,
        config: { sessionKey: key, cookieSecure, cookieMigrationUntil },
      });
    const before = await makeApp(false);
    const after = await makeApp(true);
    const migrating = await makeApp(true, Date.now() + 60_000);
    try {
      const client = await device(email, password, FIREFOX_LINUX, before);
      const legacyCookie = client.cookie;
      const currentSession = async () =>
        (await client.get('/api/auth/sessions')).data.sessions.find((session) => session.current)
          .id;
      const sid = await currentSession();
      const withoutMigration = Object.assign(new Client(after), { cookie: legacyCookie });
      expect((await withoutMigration.get('/api/auth/me')).data.code).toBe('UNAUTHORIZED');

      client.app = migrating;
      const upgraded = await client.get('/api/auth/me');
      expect(upgraded.statusCode).toBe(200);
      const hostCookie = upgraded.cookies.find((cookie) => cookie.name === '__Host-onward_session');
      expect(hostCookie).toMatchObject({
        secure: true,
        path: '/',
        sameSite: 'Strict',
        httpOnly: true,
      });
      expect(hostCookie.domain).toBeUndefined();
      expect(upgraded.cookies.find((cookie) => cookie.name === 'onward_session')?.maxAge).toBe(0);
      expect(await currentSession()).toBe(sid);

      client.app = after;
      expect((await client.post('/api/auth/logout')).statusCode).toBe(204);
      const revoked = Object.assign(new Client(migrating), { cookie: legacyCookie });
      expect((await revoked.get('/api/auth/me')).data.code).toBe('SESSION_REVOKED');

      expect((await client.post('/api/auth/login', { email, password })).statusCode).toBe(200);
      client.app = migrating;
      client.cookie = `${legacyCookie}; ${client.cookie}`;
      expect((await client.get('/api/auth/me')).data.user.email).toBe(email);
    } finally {
      await Promise.all([before.close(), after.close(), migrating.close()]);
    }
  });
});

describe('popis zařízení (TS7)', () => {
  it.each([
    [FIREFOX_LINUX, 'Firefox', 'Linux'],
    [SAFARI_IPHONE, 'Safari', 'iOS'],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
      'Edge',
      'Windows',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/142.0.0.0 Safari/537.36',
      'Chrome',
      'Linux',
    ],
    [
      'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
      'Chrome',
      'Android',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
      'Safari',
      'macOS',
    ],
    ['curl/8.11.0', null, null],
    [undefined, null, null],
  ])('%s', (userAgent, browser, os) => {
    expect(describeDevice(userAgent)).toEqual({ browser, os });
  });
});

describe('rotace klíče session cookie (TS7)', () => {
  const withKeys = (keys) =>
    buildApp({ mongo: ctx.mongo, config: { sessionKey: keys, cookieSecure: false } });

  it('starý klíč dál dešifruje a cookie dostane novou podobu; po odebrání starého neplatí', async () => {
    const { email, password } = await account();
    const [oldKey, newKey] = [randomBytes(32), randomBytes(32)];
    const before = await withKeys([oldKey]);
    const rotated = await withKeys([newKey, oldKey]);
    const after = await withKeys([newKey]);
    try {
      const client = await device(email, password, FIREFOX_LINUX, before);
      const oldCookie = client.cookie;

      client.app = rotated;
      expect((await client.get('/api/projects')).statusCode).toBe(200);
      expect(client.cookie).not.toBe(oldCookie); // přešifrováno novým klíčem

      client.app = after;
      expect((await client.get('/api/projects')).statusCode).toBe(200);
      const stale = Object.assign(new Client(after), { cookie: oldCookie });
      expect((await stale.get('/api/projects')).data.code).toBe('UNAUTHORIZED');
    } finally {
      await Promise.all([before.close(), rotated.close(), after.close()]);
    }
  });

  it('config načte ze souboru víc klíčů po 32 bajtech (první šifruje) i z SESSION_KEY', async () => {
    const [first, second] = [randomBytes(32), randomBytes(32)];
    const MONGO_URL = 'mongodb://localhost:27017/onward';
    const dir = await mkdtemp(join(tmpdir(), 'onward-keys-'));
    try {
      const file = join(dir, 'session_key');
      await writeFile(file, Buffer.concat([first, second]));
      expect(loadConfig({ MONGO_URL, SESSION_KEY_FILE: file }).sessionKey).toEqual([first, second]);
      await writeFile(file, randomBytes(40));
      expect(() => loadConfig({ MONGO_URL, SESSION_KEY_FILE: file })).toThrow(/32-byte keys/);
    } finally {
      await rm(dir, { recursive: true });
    }
    const env = { MONGO_URL, SESSION_KEY: `${first.toString('hex')},${second.toString('hex')}` };
    expect(loadConfig(env).sessionKey).toEqual([first, second]);
    expect(() => loadConfig({ MONGO_URL, SESSION_KEY: 'abcd' })).toThrow(/32 bytes/);
  });
});
