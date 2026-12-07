import { randomBytes } from 'node:crypto';
import { AbstractCursor, MongoClient, MongoOperationTimeoutError, MongoServerError } from 'mongodb';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { READ_OPTIONS, isQueryTimeout } from '../src/db/mongo.js';
import { CSV_EXPORT_LIMIT, PROJECT_READ_LIMIT } from '../src/http/read-limits.js';
import { taskStatsCursor } from '../src/read-models/project-summaries.js';
import { Client, testDbUrl, useApp, uuid } from './helpers.js';

const sessionKey = randomBytes(32);
const ctx = useApp({ sessionKey });
const TODAY = '2026-12-04';

/**
 * Úkoly vložené rovnou do databáze (rychlé hromadné zakládání).
 * @param {(index: number) => Record<string, unknown>} [extra] pole přepisující výchozí
 */
function taskDocs(ownerId, projectId, sectionId, count, extra = (_index) => ({})) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => ({
    _id: uuid(),
    ownerId,
    projectId,
    sectionId,
    parentId: null,
    rank: `r${String(i).padStart(6, '0')}`,
    title: `Úkol ${i}`,
    done: false,
    doneAt: null,
    priority: 'none',
    due: null,
    note: '',
    createdAt: now,
    updatedAt: now,
    ...extra(i),
  }));
}

const ownerOf = async (projectId) =>
  (await ctx.mongo.db.collection('projects').findOne({ _id: projectId })).ownerId;

/** Všechny hodnoty klíče `stage` kdekoli ve výstupu `explain`. */
function stagesOf(node, found = new Set()) {
  if (Array.isArray(node)) for (const item of node) stagesOf(item, found);
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'stage' && typeof value === 'string') found.add(value);
      else stagesOf(value, found);
    }
  }
  return found;
}

/** Zvolený plán z `explain` (bez zamítnutých plánů, ty FETCH mít smějí). */
function winningPlanOf(node) {
  if (!node || typeof node !== 'object') return undefined;
  if ('winningPlan' in node) return node.winningPlan;
  for (const value of Object.values(node)) {
    const found = winningPlanOf(value);
    if (found) return found;
  }
  return undefined;
}

/** Druhá instance API nad stejnou databází; session cookie klienta platí (stejný klíč, `sessions`). */
async function secondApp(mongo, client) {
  const app = await buildApp({
    mongo,
    config: { sessionKey, cookieSecure: false },
  });
  const other = new Client(app);
  other.cookie = client.cookie;
  return { app, client: other };
}

describe('časový limit čtení (TS47)', () => {
  /** Uživatel s projektem, úkolem s poznámkou a podúkolem (aby běžely i dotazy na kontext). */
  async function seed() {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Byt');
    const parent = await client.createTask(sectionId, 'Koupelna', { note: 'dlažba a obklady' });
    await client.createTask(sectionId, 'Dlažba', { parentId: parent, due: TODAY });
    return { client, id };
  }

  const READ_URLS = (id) => [
    '/api/projects?status=active&include=sections',
    `/api/projects/${id}`,
    `/api/projects/${id}/export.csv`,
    `/api/views/today?today=${TODAY}`,
    `/api/views/upcoming?today=${TODAY}`,
    '/api/search?q=dlazba',
  ];
  // Čtení, která musí posílat `maxTimeMS` (koš čte z `ops`).
  const MONITORED_URLS = (id) => [...READ_URLS(id), '/api/trash'];

  let monitored;
  let commands = [];
  beforeAll(async () => {
    monitored = new MongoClient(testDbUrl(ctx.dbName), { monitorCommands: true });
    await monitored.connect();
    monitored.on('commandStarted', ({ commandName, command }) => {
      const collection = command[commandName];
      if (['find', 'aggregate', 'count'].includes(commandName)) {
        commands.push({ commandName, collection, maxTimeMS: command.maxTimeMS });
      }
    });
  });
  afterAll(async () => monitored?.close());

  it('každé čtení projektu, souhrnů, pohledů a hledání posílá databázi maxTimeMS', async () => {
    const { client, id } = await seed();
    const { app, client: monitoredClient } = await secondApp(
      { client: monitored, db: monitored.db(ctx.dbName) },
      client,
    );
    try {
      for (const url of MONITORED_URLS(id)) {
        commands = [];
        const res = await monitoredClient.get(url);
        expect(res.statusCode, url).toBe(200);
        // Autentizace (`sessions`, `users`) není čtení na žádost uživatele.
        const reads = commands.filter((c) =>
          ['projects', 'sections', 'tasks', 'ops'].includes(c.collection),
        );
        expect(reads.length, url).toBeGreaterThan(0);
        for (const read of reads) {
          expect(read, url).toMatchObject(READ_OPTIONS);
        }
      }
    } finally {
      await app.close();
    }
  });

  describe('chyba vypršení z databáze', () => {
    const timeout = () =>
      new MongoServerError({
        message: 'operation exceeded time limit',
        code: 50,
        codeName: 'MaxTimeMSExpired',
      });
    afterEach(() => vi.restoreAllMocks());

    it.each(READ_URLS('ID'))('%s → 503 QUERY_TIMEOUT s Retry-After', async (template) => {
      const { client, id } = await seed();
      // Každé čtení z kolekce úkolů selže tak, jak ho ukončí MongoDB po `maxTimeMS`.
      const toArray = AbstractCursor.prototype.toArray;
      vi.spyOn(AbstractCursor.prototype, 'toArray').mockImplementation(function () {
        return this.namespace.collection === 'tasks'
          ? Promise.reject(timeout())
          : toArray.call(this);
      });
      const res = await client.get(template.replace('ID', id));
      expect(res.statusCode).toBe(503);
      expect(res.data).toMatchObject({ code: 'QUERY_TIMEOUT', status: 503 });
      expect(res.headers['retry-after']).toBe('5');
      // Ostatní chyby databáze se dál hlásí jako 500.
      vi.restoreAllMocks();
      vi.spyOn(AbstractCursor.prototype, 'toArray').mockRejectedValue(new Error('boom'));
      expect((await client.get(template.replace('ID', id))).statusCode).toBe(500);
    });

    it('isQueryTimeout pozná vypršení maxTimeMS i časový limit ovladače, ostatní chyby ne', () => {
      expect(isQueryTimeout(timeout())).toBe(true);
      expect(isQueryTimeout(new MongoOperationTimeoutError('timeout'))).toBe(true);
      expect(isQueryTimeout(Object.assign(new Error('dup'), { code: 11000 }))).toBe(false);
      expect(isQueryTimeout(new Error('network'))).toBe(false);
      expect(isQueryTimeout(null)).toBe(false);
    });
  });
});

describe('vlastní limity čtení (TS47)', () => {
  it('načtení projektu: nad limit 429 RATE_LIMITED s Retry-After, jiný účet i jiné trasy projdou', async () => {
    const client = await ctx.signUp();
    const other = await ctx.signUp();
    const { id } = await client.createProject();
    for (let i = 0; i < PROJECT_READ_LIMIT.max; i += 1) {
      const res = await client.get(`/api/projects/${id}`);
      if (res.statusCode !== 200) throw new Error(`request ${i}: ${res.statusCode} ${res.body}`);
    }
    const blocked = await client.get(`/api/projects/${id}`);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.data).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    expect((await client.get('/api/projects')).statusCode).toBe(200);
    const { id: otherId } = await other.createProject();
    expect((await other.get(`/api/projects/${otherId}`)).statusCode).toBe(200);
  });

  it('CSV export: nad limit 429, čítač je oddělený od načtení projektu', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('Byt');
    for (let i = 0; i < CSV_EXPORT_LIMIT.max; i += 1) {
      const res = await client.get(`/api/projects/${id}/export.csv`);
      if (res.statusCode !== 200) throw new Error(`request ${i}: ${res.statusCode} ${res.body}`);
    }
    const blocked = await client.get(`/api/projects/${id}/export.csv`);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.data).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect((await client.get(`/api/projects/${id}`)).statusCode).toBe(200);
  });

  it('cizí a neexistující projekt dál vrací 404 (i s limity)', async () => {
    const client = await ctx.signUp();
    const other = await ctx.signUp();
    const { id } = await other.createProject();
    expect((await client.get(`/api/projects/${id}`)).statusCode).toBe(404);
    expect((await client.get(`/api/projects/${id}/export.csv`)).statusCode).toBe(404);
  });
});

describe('souhrny projektů (TS47)', () => {
  it('explain agregace počtů: krycí index, žádná fáze FETCH, žádný načtený dokument', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Byt');
    const archivedSection = await client.createSection(id, 'Starý');
    expect((await client.post(`/api/sections/${archivedSection}/archive`)).statusCode).toBe(200);
    const ownerId = await ownerOf(id);
    const tasks = ctx.mongo.db.collection('tasks');
    await tasks.insertMany([
      ...taskDocs(ownerId, id, sectionId, 200, (i) => ({
        due: i % 3 ? null : '2026-12-01',
        done: i % 5 === 0,
        note: 'x'.repeat(200),
      })),
      ...taskDocs(ownerId, id, archivedSection, 50),
    ]);

    const explain = await taskStatsCursor(ctx.mongo.db, {
      ownerId,
      projectIds: [id],
      archivedSectionIds: [archivedSection],
      today: TODAY,
    }).explain('executionStats');
    const stages = stagesOf(winningPlanOf(explain));
    expect(stages).toContain('IXSCAN');
    expect(stages).not.toContain('FETCH');
    expect(stages).not.toContain('COLLSCAN');
    expect(JSON.stringify(explain)).toContain('"totalDocsExamined":0');

    // Stejné číslo vrací API (archivovaný oddíl se nepočítá).
    const summary = await client.get(`/api/projects?today=${TODAY}`);
    expect(summary.statusCode, summary.body).toBe(200);
    expect(summary.data.projects[0].stats.allTasks).toBe(200);
  });
});
