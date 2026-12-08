import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { afterAll, beforeAll, inject } from 'vitest';
import { buildApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrations.js';
import { connectMongo, ensureIndexes } from '../src/db/mongo.js';

export const uuid = () => randomUUID();

/**
 * Adresa testovací databáze `dbName` na MongoDB z global-setup. TS8: s přihlášením (root v db
 * `admin`), proto `authSource=admin`.
 * @param {string} dbName
 */
export const testDbUrl = (dbName) =>
  `${inject('mongoUrl')}/${dbName}?directConnection=true&authSource=admin`;

/**
 * Připraví aplikaci nad vlastní databází (každý testovací soubor má svou,
 * takže se testy navzájem neovlivní) a vrátí pomocníky.
 * @param {Record<string, unknown>} [config] přepsání konfigurace (např. režim registrace)
 * @param {{ logger?: any }} [options] `logger` pro Fastify (TS12: testy auditních logů)
 */
export function useApp(config = {}, { logger = false } = {}) {
  const ctx = {};

  beforeAll(async () => {
    const dbName = `onward_test_${randomBytes(4).toString('hex')}`;
    ctx.dbName = dbName;
    ctx.mongo = await connectMongo(testDbUrl(dbName));
    // Stejně jako server.js: migrace, potom indexy (TS19).
    await runMigrations(ctx.mongo.db);
    await ensureIndexes(ctx.mongo.db);
    ctx.app = await buildApp({
      mongo: ctx.mongo,
      config: { sessionKey: randomBytes(32), cookieSecure: false, ...config },
      logger,
    });
  });

  afterAll(async () => {
    await ctx.app?.close();
    await ctx.mongo?.db.dropDatabase();
    await ctx.mongo?.client.close();
  });

  /**
   * Založí uživatele přímo v DB (jako CLI) a vrátí přihlášeného klienta. F1: účet má tarif
   * `paid` bez konce (kvóty instance, všechny funkce); `fields` přepíše pole účtu (tarif).
   */
  ctx.signUp = async (email = `${uuid()}@test.cz`, password = 'heslo-123', fields = {}) => {
    await ctx.mongo.db.collection('users').insertOne({
      _id: uuid(),
      email,
      passwordHash: await hash(password),
      opSeq: 0,
      createdAt: new Date(),
      plan: 'paid',
      planUntil: null,
      trialUntil: null,
      ...fields,
    });
    const client = new Client(ctx.app);
    const res = await client.post('/api/auth/login', { email, password });
    if (res.statusCode !== 200) throw new Error(`login failed ${res.body}`);
    return client;
  };

  return ctx;
}

/** Malý HTTP klient nad `app.inject()`, který si pamatuje session cookie. */
export class Client {
  constructor(app) {
    this.app = app;
    this.cookie = '';
  }

  async request(method, url, payload) {
    const res = await this.app.inject({
      method,
      url,
      payload,
      headers: this.cookie ? { cookie: this.cookie } : {},
    });
    const setCookie =
      res.cookies.find((c) => c.name === '__Host-onward_session') ??
      res.cookies.find((c) => c.name === 'onward_session');
    // `res.cookies` vrací dekódovanou hodnotu (obsahuje `;`), prohlížeč posílá zakódovanou.
    if (setCookie) this.cookie = `${setCookie.name}=${encodeURIComponent(setCookie.value)}`;
    return Object.assign(res, { data: res.body ? safeJson(res.body) : undefined });
  }

  get(url) {
    return this.request('GET', url);
  }
  post(url, payload) {
    return this.request('POST', url, payload);
  }
  patch(url, payload) {
    return this.request('PATCH', url, payload);
  }
  put(url, payload) {
    return this.request('PUT', url, payload);
  }
  delete(url, payload) {
    return this.request('DELETE', url, payload);
  }

  /** Založí projekt a vrátí id projektu a jeho výchozího oddílu. */
  async createProject(name = 'Projekt') {
    const id = uuid();
    const sectionId = uuid();
    const res = await this.post('/api/projects', {
      id,
      name,
      sections: [{ id: sectionId, name: 'Úkoly' }],
    });
    if (res.statusCode !== 200) throw new Error(res.body);
    return { id, sectionId, res };
  }

  async createSection(projectId, name = 'Oddíl') {
    const id = uuid();
    const res = await this.post(`/api/projects/${projectId}/sections`, { id, name });
    if (res.statusCode !== 200) throw new Error(res.body);
    return id;
  }

  async createTask(sectionId, title, extra = {}) {
    const id = uuid();
    const res = await this.post('/api/tasks', { id, sectionId, parentId: null, title, ...extra });
    if (res.statusCode !== 200) throw new Error(res.body);
    return id;
  }

  async project(id) {
    return (await this.get(`/api/projects/${id}`)).data;
  }

  async task(projectId, taskId) {
    return (await this.project(projectId)).tasks.find((t) => t._id === taskId);
  }
}

function safeJson(body) {
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
