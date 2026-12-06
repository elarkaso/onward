import { describe, expect, it } from 'vitest';
import { Client, useApp } from './helpers.js';

const ctx = useApp();

describe('auth (UC-15)', () => {
  it('logs in, returns the user, and keeps the session in an HttpOnly SameSite=Strict cookie', async () => {
    const client = await ctx.signUp('ja@onward.cz', 'spravne-heslo');
    const me = await client.get('/api/auth/me');
    expect(me.statusCode).toBe(200);
    expect(me.data.user.email).toBe('ja@onward.cz');

    const login = await new Client(ctx.app).post('/api/auth/login', {
      email: 'JA@onward.cz ',
      password: 'spravne-heslo',
    });
    const cookie = login.cookies.find((c) => c.name === 'onward_session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
  });

  it('rejects a wrong password and an unknown e-mail with the same 401 problem', async () => {
    await ctx.signUp('druhy@onward.cz', 'spravne-heslo');
    const anon = new Client(ctx.app);
    const wrong = await anon.post('/api/auth/login', { email: 'druhy@onward.cz', password: 'x' });
    const unknown = await anon.post('/api/auth/login', { email: 'nikdo@onward.cz', password: 'x' });
    for (const res of [wrong, unknown]) {
      expect(res.statusCode).toBe(401);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.data.code).toBe('UNAUTHORIZED');
    }
  });

  it('protects data routes and forgets the session after logout', async () => {
    const anon = new Client(ctx.app);
    expect((await anon.get('/api/projects')).data.code).toBe('UNAUTHORIZED');
    expect((await anon.post('/api/projects', {})).statusCode).toBe(401);

    const client = await ctx.signUp();
    expect((await client.post('/api/auth/logout')).statusCode).toBe(204);
    expect((await client.get('/api/auth/me')).statusCode).toBe(401);
  });

  it('rate-limits repeated login attempts', async () => {
    const anon = new Client(ctx.app);
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await anon.post('/api/auth/login', { email: 'brute@onward.cz', password: `p${i}` });
    }
    expect(last.statusCode).toBe(429);
    expect(last.data.code).toBe('RATE_LIMITED');
  });

  it('answers health checks without login', async () => {
    const res = await new Client(ctx.app).get('/api/health');
    expect(res.statusCode).toBe(200);
  });

  it('zakazuje HTTP cache pro data účtu i chyby před obsluhou trasy (TS39)', async () => {
    const user = await ctx.signUp();
    const anonymous = new Client(ctx.app);
    const invalid = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: '{',
      headers: { 'content-type': 'application/json' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.headers['cache-control']).toBe('no-store');
    const cases = /** @type {const} */ ([
      [await user.get('/api/auth/me'), 200],
      [await user.get('/api/auth/sessions'), 200],
      [await user.get('/api/projects'), 200],
      [await user.get('/api/export'), 200],
      [await anonymous.get('/api/projects'), 401],
      [await anonymous.get('/api/neexistuje'), 404],
    ]);
    for (const [response, status] of cases) {
      expect(response.statusCode).toBe(status);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });
});
