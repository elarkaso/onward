import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, migrationStatus, runMigrations } from '../src/db/migrations.js';
import { testDbUrl, useApp } from './helpers.js';

const ctx = useApp();
const DAY = 86_400_000;
const records = () => ctx.mongo.db.collection('migrations');
/** Migraci jde spustit znovu jen po smazání jejího záznamu. */
const rerun = async (id) => {
  await records().deleteOne({ _id: id });
  return runMigrations(ctx.mongo.db);
};

describe('migrace dat (TS19)', () => {
  it('nová databáze má záznam každé migrace a podruhé se nic nespustí', async () => {
    const stored = await records().find({}).toArray();
    expect(stored.map((r) => r._id)).toEqual(MIGRATIONS.map((m) => m.id));
    expect(stored[0]).toMatchObject({
      appliedAt: expect.any(Date),
      durationMs: expect.any(Number),
    });
    expect(await runMigrations(ctx.mongo.db)).toEqual([]);
  });

  it('n6-ops-expires-at: operace bez expiresAt vyprší 24 h po vzniku, index at_1 zmizí', async () => {
    const ops = ctx.mongo.db.collection('ops');
    const at = new Date('2026-12-01T10:00:00Z');
    await ops.insertOne({
      _id: 'legacy',
      ownerId: 'x',
      seq: 1,
      type: 'task.complete',
      at,
      before: [],
    });
    await ops.createIndex({ at: 1 }, { expireAfterSeconds: 86_400 });

    expect(await rerun('n6-ops-expires-at')).toEqual(['n6-ops-expires-at']);
    expect((await ops.findOne({ _id: 'legacy' })).expiresAt).toEqual(new Date(at.getTime() + DAY));
    expect((await ops.indexes()).map((i) => i.name)).not.toContain('at_1');
    // Idempotentní: znovu nic nezmění ani nespadne (chybějící index).
    expect(await rerun('n6-ops-expires-at')).toEqual(['n6-ops-expires-at']);
  });

  it('ts13-trash-summary: smazání z doby před TS13 dostane popis a koš ho ukáže', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Byt');
    const parent = await client.createTask(sectionId, 'Dlažba');
    await client.createTask(sectionId, 'Změřit', { parentId: parent });
    const del = await client.delete(`/api/tasks/${parent}`);
    const ops = ctx.mongo.db.collection('ops');
    const { trash } = await ops.findOne({ _id: del.data.opId });
    await ops.updateOne({ _id: del.data.opId }, { $unset: { trash: '' } });

    await rerun('ts13-trash-summary');
    expect((await ops.findOne({ _id: del.data.opId })).trash).toEqual(trash);
    const [item] = (await client.get('/api/trash')).data.items;
    expect(item).toMatchObject({
      kind: 'task',
      title: 'Dlažba',
      counts: { tasks: 1, subtasks: 1 },
      sectionName: 'Úkoly',
    });
  });

  it('ts60-drop-legacy-session-fields: účty ztratí pole cookie z doby před TS7, nic jiného', async () => {
    const users = ctx.mongo.db.collection('users');
    await users.insertMany([
      { _id: 'ts60-old', email: 'old@test.cz', opSeq: 2, sessionVersion: 3, credentialVersion: 1 },
      { _id: 'ts60-restored', email: 'r@test.cz', opSeq: 0, legacySessionsDisabled: true },
    ]);
    expect(await rerun('ts60-drop-legacy-session-fields')).toEqual([
      'ts60-drop-legacy-session-fields',
    ]);
    expect(
      await users
        .find({ _id: /^ts60-/ })
        .sort({ _id: 1 })
        .toArray(),
    ).toEqual([
      { _id: 'ts60-old', email: 'old@test.cz', opSeq: 2, credentialVersion: 1 },
      { _id: 'ts60-restored', email: 'r@test.cz', opSeq: 0 },
    ]);
  });

  it('migrace běží v pořadí; po chybě se zastaví bez záznamu a příště proběhne znovu', async () => {
    const order = [];
    let fail = true;
    const list = [
      { id: 'test-a', description: 'A', up: async () => order.push('a') },
      {
        id: 'test-b',
        description: 'B',
        up: async () => {
          order.push('b');
          if (fail) throw new Error('boom');
        },
      },
      { id: 'test-c', description: 'C', up: async () => order.push('c') },
    ];
    await expect(runMigrations(ctx.mongo.db, { migrations: list })).rejects.toThrow('boom');
    expect(order).toEqual(['a', 'b']);
    expect((await migrationStatus(ctx.mongo.db, list)).pending).toEqual(['test-b', 'test-c']);

    fail = false;
    expect(await runMigrations(ctx.mongo.db, { migrations: list })).toEqual(['test-b', 'test-c']);
    expect(order).toEqual(['a', 'b', 'b', 'c']);
    await records().deleteMany({ _id: /^test-/ });
  });

  it('záznam neznámé migrace (novější verze API) se zaloguje jako varování', async () => {
    await records().insertOne({ _id: 'z-budoucnosti', appliedAt: new Date() });
    const warnings = [];
    const log = { info: () => {}, warn: (fields) => warnings.push(fields) };
    await runMigrations(ctx.mongo.db, { log });
    expect(warnings).toEqual([{ event: 'db.migration_unknown', ids: ['z-budoucnosti'] }]);
    expect((await migrationStatus(ctx.mongo.db)).unknown).toEqual(['z-budoucnosti']);
    await records().deleteOne({ _id: 'z-budoucnosti' });
  });

  it('CLI `npm run migrate`: spustí čekající migraci a vypíše stav', async () => {
    await records().deleteOne({ _id: 'ts13-trash-summary' });
    const cli = fileURLToPath(new URL('../src/cli/migrate.js', import.meta.url));
    const run = (...args) =>
      spawnSync(process.execPath, [cli, ...args], {
        env: { ...process.env, MONGO_URL: testDbUrl(ctx.dbName) },
        encoding: 'utf8',
      });
    const status = run('--status');
    expect(status.status).toBe(0);
    expect(status.stdout).toContain('… ts13-trash-summary  čeká');

    const migrate = run();
    expect(migrate.status, migrate.stderr).toBe(0);
    expect(migrate.stdout).toContain('Migrace ts13-trash-summary proběhla');
    expect(migrate.stdout).toMatch(/✓ n6-ops-expires-at {2}\d{4}-/);
    expect(run().stdout).toContain('Žádná čekající migrace.');
  });
});
