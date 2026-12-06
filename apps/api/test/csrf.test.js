import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();

/**
 * Požadavek přihlášeného klienta s vlastními hlavičkami (jako by ho poslal prohlížeč).
 * @param {import('./helpers.js').Client} client
 * @param {{ method?: import('fastify').HTTPMethods, url: string, payload?: string | object,
 *   headers?: Record<string, string> }} request
 */
async function send(client, { method = 'POST', url, payload, headers = {} }) {
  return ctx.app.inject({
    method,
    url,
    payload,
    headers: { cookie: client.cookie, host: 'onward.example', ...headers },
  });
}

const newProject = () => ({
  id: uuid(),
  name: 'Z cizí stránky',
  sections: [{ id: uuid(), name: 'Úkoly' }],
});

describe('CSRF (TS9)', () => {
  it.each([
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site: same-site (sousední subdoména)', { 'sec-fetch-site': 'same-site' }],
    ['Origin jiného webu (prohlížeč bez Sec-Fetch-Site)', { origin: 'https://evil.example' }],
    ['Origin: null (izolovaný rám)', { origin: 'null' }],
  ])('%s → 403 CROSS_SITE a nic se nezmění', async (_name, headers) => {
    const client = await ctx.signUp();
    const res = await send(client, { url: '/api/projects', payload: newProject(), headers });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('CROSS_SITE');
    expect((await client.get('/api/projects')).data.projects).toEqual([]);
  });

  it('platí i pro DELETE a pro přihlášení a odhlášení', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject();
    const cross = { 'sec-fetch-site': 'cross-site' };
    const del = await send(client, {
      method: 'DELETE',
      url: `/api/projects/${id}`,
      headers: cross,
    });
    expect(del.statusCode).toBe(403);
    const logout = await send(client, { url: '/api/auth/logout', headers: cross });
    expect(logout.statusCode).toBe(403);
    expect((await client.get('/api/auth/me')).statusCode).toBe(200);
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'a@test.cz', password: 'cokoli-dlouheho' },
      headers: { origin: 'https://evil.example' },
    });
    expect(login.statusCode).toBe(403);
  });

  it('vlastní stránka, adresa zadaná uživatelem a klienti mimo prohlížeč projdou', async () => {
    const client = await ctx.signUp();
    for (const headers of [
      { 'sec-fetch-site': 'same-origin', origin: 'https://onward.example' },
      { 'sec-fetch-site': 'none' },
      { origin: 'https://onward.example' },
      {},
    ]) {
      const res = await send(client, { url: '/api/projects', payload: newProject(), headers });
      expect(res.statusCode).toBe(200);
    }
    // čtení z cizí stránky neblokuje (cookie SameSite=Strict ho stejně nepošle)
    const read = await send(client, {
      method: 'GET',
      url: '/api/projects',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(read.statusCode).toBe(200);
  });

  it('tělo jiné než JSON (formulář, text/plain) → 415', async () => {
    const client = await ctx.signUp();
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
      const res = await send(client, {
        url: '/api/projects',
        payload: JSON.stringify(newProject()),
        headers: { 'content-type': type },
      });
      expect(res.statusCode).toBe(415);
    }
    expect((await client.get('/api/projects')).data.projects).toEqual([]);
  });
});
