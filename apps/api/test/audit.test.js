import { BACKUP_MEDIA_TYPE } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { emailHasher } from '../src/http/audit.js';
import { Client, useApp, uuid } from './helpers.js';

/** Řádky logu (pino JSON), které aplikace zapsala. */
const lines = [];
const logger = { level: 'info', stream: { write: (line) => lines.push(JSON.parse(line)) } };
const ctx = useApp(
  { registration: 'code', registrationCode: 'pozvanka-2026', loginRateLimit: 3 },
  { logger },
);

/** Auditní události od značky `from` (index do `lines`). */
const events = (from) => lines.slice(from).filter((line) => line.event);
const WARN = 40;
const INFO = 30;

describe('auditní log (TS12)', () => {
  it('request log keeps the path and request ID, but not the search term', async () => {
    const client = await ctx.signUp();
    const { user } = (await client.get('/api/auth/me')).data;
    const from = lines.length;
    expect((await client.get('/api/search?q=private-search-term')).statusCode).toBe(200);
    const found = lines.slice(from);
    const incoming = found.find((line) => line.req?.url === '/api/search');
    expect(incoming).toMatchObject({ reqId: expect.any(String), req: { method: 'GET' } });
    expect(found).toContainEqual(
      expect.objectContaining({ reqId: incoming.reqId, res: { statusCode: 200, userId: user.id } }),
    );
    expect(JSON.stringify(found)).not.toContain('private-search-term');
  });

  it('audituje přenosy a mazání bez obsahu, opakované potvrzení není další smazání', async () => {
    const client = await ctx.signUp();
    const userId = (await client.get('/api/auth/me')).data.user.id;
    const from = lines.length;
    const name = 'Soukromý název projektu';
    const note = 'Soukromá poznámka v úkolu';
    const { id, sectionId } = await client.createProject(name);
    await client.createTask(sectionId, 'Soukromý úkol', { note });
    const json = await client.get('/api/export');
    const csv = await client.get(`/api/projects/${id}/export.csv`);
    const backup = await client.get('/api/export?format=jsonl');
    for (const payload of [
      { format: 'json', data: json.data },
      { format: 'csv', name, content: csv.body },
    ]) {
      expect((await client.post('/api/import', payload)).statusCode).toBe(200);
    }
    const restored = await ctx.app.inject({
      method: 'POST',
      url: '/api/import/backup',
      headers: { cookie: client.cookie, 'content-type': BACKUP_MEDIA_TYPE },
      payload: backup.body,
    });
    expect(restored.statusCode).toBe(200);
    const remove = {
      method: 'DELETE',
      url: `/api/projects/${id}`,
      headers: { cookie: client.cookie, 'idempotency-key': `${Date.now()}:${uuid()}` },
    };
    const opId = (await ctx.app.inject(remove)).json().opId;
    expect((await ctx.app.inject(remove)).json().replayed).toBe(true);
    expect((await client.delete(`/api/trash/${opId}`)).statusCode).toBe(204);
    const second = await client.createProject(name);
    expect((await client.delete(`/api/projects/${second.id}`)).statusCode).toBe(200);
    expect((await client.delete('/api/trash')).data).toEqual({ purged: 1 });
    expect((await client.get(`/api/projects/${id}/export.csv`)).statusCode).toBe(404);
    expect((await client.post('/api/import', { format: 'json', data: {} })).statusCode).toBe(400);

    expect(events(from)).toMatchObject([
      { event: 'data.export', userId, format: 'json' },
      { event: 'data.export', userId, format: 'csv', projectId: id },
      { event: 'data.export', userId, format: 'jsonl' },
      { event: 'data.import', userId, format: 'json', projects: 1 },
      { event: 'data.import', userId, format: 'csv', projects: 1 },
      { event: 'data.import', userId, format: 'jsonl', tasks: 1 },
      { event: 'project.delete', userId, projectId: id, opId },
      { event: 'trash.purge', userId, opId, purged: 1 },
      { event: 'project.delete', userId, projectId: second.id },
      { event: 'trash.purge', userId, purged: 1 },
    ]);
    const logged = JSON.stringify(lines.slice(from));
    for (const secret of [name, note, 'Soukromý úkol', client.cookie]) {
      expect(logged).not.toContain(secret);
    }
  });

  it('přihlášení: neúspěch s pseudonymem e-mailu, jedno 429 na okno, úspěch se zařízením', async () => {
    const email = `${uuid()}@test.cz`;
    const client = await ctx.signUp(email, 'heslo-123');
    const from = lines.length;
    const attacker = new Client(ctx.app);

    await attacker.post('/api/auth/login', { email: 'nikdo@test.cz', password: 'x' });
    await attacker.post('/api/auth/login', { email: email.toUpperCase(), password: 'spatne' });
    await attacker.post('/api/auth/login', { email, password: 'spatne' });
    // Limit 3 na klienta + e-mail: čtvrtý a pátý pokus 429, do logu jen první.
    expect((await attacker.post('/api/auth/login', { email, password: 'x' })).statusCode).toBe(429);
    expect((await attacker.post('/api/auth/login', { email, password: 'x' })).statusCode).toBe(429);

    const user = (await client.get('/api/auth/me')).data.user;
    const found = events(from);
    expect(found.map((e) => [e.event, e.reason ?? e.limit])).toEqual([
      ['auth.login_failed', 'unknown_email'],
      ['auth.login_failed', 'wrong_password'],
      ['auth.login_failed', 'wrong_password'],
      ['rate_limited', 'login'],
    ]);
    const [unknown, upper, lower, limited] = found;
    expect(upper.emailHash).toMatch(/^[0-9a-f]{16}$/);
    expect(upper.emailHash).toBe(lower.emailHash);
    expect(unknown.emailHash).not.toBe(lower.emailHash);
    expect(lower).toMatchObject({ level: WARN, userId: user.id, ip: '127.0.0.1' });
    expect(lower.reqId).toBeTruthy();
    expect(limited.level).toBe(WARN);
    // Pseudonym je HMAC, ne prostý hash: bez klíče serveru nejde dopočítat.
    expect(emailHasher(Buffer.alloc(32))(email)).not.toBe(lower.emailHash);

    const ok = lines.length;
    const device = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email, password: 'heslo-123' },
      // Jiný klient: tenhle e-mail má z 127.0.0.1 vyčerpaný limit.
      remoteAddress: '203.0.113.9',
      headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Firefox/140.0' },
    });
    expect(device.statusCode).toBe(200);
    expect(events(ok)).toEqual([
      expect.objectContaining({
        event: 'auth.login',
        level: INFO,
        userId: user.id,
        browser: 'Firefox',
        os: 'Linux',
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain(email);
    expect(JSON.stringify(lines)).not.toContain('spatne');
  });

  it('účet: heslo, zařízení, cizí stránka, odhlášení, odvolaná cookie, registrace, smazání', async () => {
    const email = `${uuid()}@test.cz`;
    const password = 'Zx9-onward-audit';
    const from = lines.length;
    const register = (payload) => new Client(ctx.app).post('/api/auth/register', payload);

    await register({ email, password, code: 'hadam' });
    const owner = new Client(ctx.app);
    await owner.post('/api/auth/register', { email, password, code: 'pozvanka-2026' });
    expect((await register({ email, password, code: 'pozvanka-2026' })).data.code).toBe(
      'EMAIL_TAKEN',
    );
    const phone = new Client(ctx.app);
    await phone.post('/api/auth/login', { email, password });
    const stolen = Object.assign(new Client(ctx.app), { cookie: phone.cookie });

    await owner.post('/api/auth/password', {
      currentPassword: 'hadam',
      newPassword: 'Zx9-onward-jine',
    });
    const newPassword = 'Zx9-onward-audit-2';
    await owner.post('/api/auth/password', { currentPassword: password, newPassword });
    await stolen.get('/api/projects');
    await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {},
      headers: { cookie: owner.cookie, 'sec-fetch-site': 'cross-site' },
    });
    await owner.post('/api/auth/sessions/revoke');
    await owner.delete('/api/auth/account', { password: newPassword });

    const user = events(from).find((e) => e.event === 'auth.register').userId;
    expect(events(from).map((e) => [e.event, e.reason ?? e.action ?? e.site ?? null])).toEqual([
      ['auth.register_failed', 'invalid_code'],
      ['auth.register', null],
      ['auth.register_failed', 'email_taken'],
      ['auth.login', null],
      ['auth.password_check_failed', 'password'],
      ['auth.password_changed', null],
      ['auth.session_rejected', 'revoked'],
      ['security.cross_site', 'cross-site'],
      ['auth.sessions_revoked', null],
      ['auth.account_deleted', null],
    ]);
    const byEvent = Object.fromEntries(events(from).map((e) => [e.event, e]));
    expect(byEvent['auth.password_changed']).toMatchObject({ userId: user, revokedSessions: 1 });
    expect(byEvent['auth.account_deleted']).toMatchObject({ userId: user, level: INFO });
    expect(byEvent['security.cross_site'].level).toBe(WARN);

    const other = await ctx.signUp();
    const logoutFrom = lines.length;
    await other.post('/api/auth/logout');
    expect(events(logoutFrom)).toEqual([
      expect.objectContaining({ event: 'auth.logout', userId: expect.any(String) }),
    ]);
    expect(JSON.stringify(lines)).not.toContain(email);
    expect(JSON.stringify(lines)).not.toContain(password);
  });
});
