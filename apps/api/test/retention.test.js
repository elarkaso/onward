import { BSON } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrations.js';
import { DOC_OVERHEAD_BYTES, docBytes, opRetainedBytes, storeBefore } from '../src/db/op-before.js';
import { measureRetention } from '../src/db/usage.js';
import { useApp, uuid } from './helpers.js';

/**
 * TS46: zadržená data „Zpět“ a koše a potvrzení příkazů mají strop na účet. Malé hodnoty, aby
 * se daly v testu překročit: cyklus „založit projekt a smazat“ zadrží ~1,1,5 kB.
 */
const quotas = { retainedBytes: 3_500, receipts: 3 };
const ctx = useApp({ quotas });
const key = () => `${Date.now()}:${uuid()}`;

const me = async (client) => (await client.get('/api/auth/me')).data.user.id;
const usageOf = async (client) =>
  (await ctx.mongo.db.collection('users').findOne({ _id: await me(client) })).usage;
/** Počítadla účtu musí sedět s daty (stejně jako po každém zápisu v ostrém provozu). */
const expectCoherent = async (client) => {
  const { retainedBytes, receipts } = await usageOf(client);
  expect({ retainedBytes, receipts }).toEqual(
    await measureRetention(ctx.mongo.db, await me(client)),
  );
};
const send = (client, method, url, payload, requestId) =>
  ctx.app.inject({
    method,
    url,
    payload,
    headers: { cookie: client.cookie, ...(requestId && { 'idempotency-key': requestId }) },
  });
const cycle = async (client, name) => {
  const { id } = await client.createProject(name);
  return client.delete(`/api/projects/${id}`);
};
const expectQuota = (res, quota) => {
  expect(res.statusCode).toBe(403);
  expect(res.json?.().code ?? res.data.code).toBe('QUOTA_EXCEEDED');
  expect((res.json?.() ?? res.data).issues[0]).toMatchObject({ quota, limit: quotas[quota] });
};

describe('strop zadržených dat (TS46)', () => {
  it('třetí cyklus „založit a smazat“ nad stropem vrátí QUOTA_EXCEEDED, trvalé smazání strop uvolní', async () => {
    const client = await ctx.signUp();
    expect((await cycle(client, 'A')).statusCode).toBe(200);
    expect((await cycle(client, 'B')).statusCode).toBe(200);
    await expectCoherent(client);

    const { id } = await client.createProject('C');
    const third = await client.delete(`/api/projects/${id}`);
    expectQuota(third, 'retainedBytes');
    // Odmítnuté smazání nic neudělalo a nezanechalo před-obraz.
    expect((await client.get('/api/projects')).data.projects.map((p) => p.name)).toContain('C');
    expect((await client.get('/api/trash')).data.items).toHaveLength(2);
    await expectCoherent(client);

    // Trvalé smazání jedné položky uvolní strop.
    const [newest] = (await client.get('/api/trash')).data.items;
    expect((await client.delete(`/api/trash/${newest.opId}`)).statusCode).toBe(204);
    await expectCoherent(client);
    expect((await client.delete(`/api/projects/${id}`)).statusCode).toBe(200);
    expect(await usageOf(client)).toMatchObject({ retainedBytes: expect.any(Number) });
    await expectCoherent(client);

    // Vyprázdnění koše vrátí zadržená data na značku poslední operace.
    expect((await client.delete('/api/trash')).data.purged).toBe(2);
    const marker = await ctx.mongo.db
      .collection('ops')
      .findOne({ ownerId: await me(client) }, { sort: { seq: -1 } });
    expect(marker).toMatchObject({ before: [], purgedAt: expect.any(Date) });
    expect((await usageOf(client)).retainedBytes).toBe(marker.retainedBytes);
    await expectCoherent(client);
  });

  it('vypršení (TTL) strop uvolní: počítadlo se před odmítnutím přeměří z dat', async () => {
    const client = await ctx.signUp();
    await cycle(client, 'A');
    await cycle(client, 'B');
    const { id } = await client.createProject('C');
    expectQuota(await client.delete(`/api/projects/${id}`), 'retainedBytes');

    // TTL monitor smaže vypršené operace bez vědomí API.
    const ownerId = await me(client);
    await ctx.mongo.db.collection('ops').deleteMany({ ownerId, type: 'project.delete' });
    expect((await usageOf(client)).retainedBytes).toBeGreaterThan(quotas.retainedBytes - 2_000);
    expect((await client.delete(`/api/projects/${id}`)).statusCode).toBe(200);
    await expectCoherent(client);
  });

  it('běžné operace drží před-obraz jen do další operace, „Zpět“ vrací jen poslední', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('P');
    const task = await client.createTask(sectionId, 'x');
    const first = await client.patch(`/api/tasks/${task}`, { note: 'a'.repeat(1_500) });
    const second = await client.patch(`/api/tasks/${task}`, { note: 'b' });
    const ownerId = await me(client);
    const ops = ctx.mongo.db.collection('ops');
    expect((await ops.find({ ownerId }).toArray()).map((op) => op._id)).toEqual([second.data.opId]);
    // Bez stropu pro běžné operace: úprava projde, i když je koš plný.
    expect((await client.post(`/api/ops/${first.data.opId}/undo`)).data.code).toBe('UNDO_STALE');
    expect((await client.post(`/api/ops/${second.data.opId}/undo`)).statusCode).toBe(200);
    await expectCoherent(client);
  });

  it('obnova z koše uvolní zdrojové smazání, až když ji další operace překryje', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('P');
    const del = await client.delete(`/api/projects/${id}`);
    const restored = await client.post(`/api/trash/${del.data.opId}/restore`);
    expect(restored.statusCode).toBe(200);
    const ops = ctx.mongo.db.collection('ops');
    // „Zpět“ obnovy vrátí položku do koše, proto zdroj zatím zůstává.
    expect(await ops.countDocuments({ _id: del.data.opId })).toBe(1);
    await client.createProject('Další');
    expect(await ops.countDocuments({ _id: del.data.opId })).toBe(0);
    expect((await client.get('/api/trash')).data.items).toEqual([]);
    await expectCoherent(client);
  });
});

/** Operace vložená přímo do DB: položka koše, která zabírá `bytes` (stav po upgradu nebo po snížení stropu). */
async function fillTrash(client, bytes) {
  const ownerId = await me(client);
  const { db } = ctx.mongo;
  await db.collection('ops').insertOne({
    _id: uuid(),
    ownerId,
    seq: 0,
    type: 'task.delete',
    at: new Date(),
    expiresAt: new Date(Date.now() + 86_400_000),
    projectIds: [],
    before: [],
    trash: {},
    undoneAt: null,
    retainedBytes: bytes,
  });
  await db
    .collection('users')
    .updateOne({ _id: ownerId }, { $inc: { 'usage.retainedBytes': bytes } });
}

describe('strop platí pro každou operaci (TS46)', () => {
  const note = (n) => ({ note: 'a'.repeat(n) });

  it('úprava, která by zadržená data zvětšila nad strop, se celá vrátí; menší a stejně velká projde', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('P');
    const task = await client.createTask(sectionId, 'x');
    await client.patch(`/api/tasks/${task}`, note(1_500));
    await client.patch(`/api/tasks/${task}`, { note: 'y' }); // před-obraz s 1,5 kB poznámkou
    await fillTrash(client, quotas.retainedBytes);
    const usage = await usageOf(client);

    // Klesající změna (nahrazuje velkou operaci malou) a neutrální změna projdou nad stropem.
    expect((await client.patch(`/api/tasks/${task}`, { note: 'z' })).statusCode).toBe(200);
    expect((await usageOf(client)).retainedBytes).toBeLessThan(usage.retainedBytes);
    expect((await client.patch(`/api/tasks/${task}`, note(1_500))).statusCode).toBe(200);

    // Růst (před-obraz s 1,5 kB poznámkou) nad stropem: 403 a nic se nezměnilo.
    const before = await usageOf(client);
    const refused = await client.patch(`/api/tasks/${task}`, { note: 'w' });
    expectQuota(refused, 'retainedBytes');
    expect((await client.task(id, task)).note).toBe('a'.repeat(1_500));
    expect(await usageOf(client)).toEqual(before);
    await expectCoherent(client);

    // „Zpět“ i vyprázdnění koše proběhnou nad stropem.
    const last = await ctx.mongo.db
      .collection('ops')
      .findOne({ ownerId: await me(client) }, { sort: { seq: -1 } });
    expect((await client.post(`/api/ops/${last._id}/undo`)).statusCode).toBe(200);
    expect((await client.delete('/api/trash')).data.purged).toBe(1);
    expect((await client.patch(`/api/tasks/${task}`, { note: 'w' })).statusCode).toBe(200);
    await expectCoherent(client);
  });

  it('import i obnova z koše nad stropem selžou celé', async () => {
    const client = await ctx.signUp();
    await client.createProject('Zdroj');
    const gone = await client.createProject('Smazaný');
    const removed = await client.delete(`/api/projects/${gone.id}`);
    const backup = (await client.get('/api/export')).data;
    await fillTrash(client, quotas.retainedBytes);
    const projects = async () => (await client.get('/api/projects')).data.projects.length;
    expect(await projects()).toBe(1);

    expectQuota(
      await client.post('/api/import', { format: 'json', data: backup }),
      'retainedBytes',
    );
    expectQuota(await client.post(`/api/trash/${removed.data.opId}/restore`), 'retainedBytes');
    expect(await projects()).toBe(1);
    expect((await client.get('/api/trash')).data.items.map((i) => i.title).filter(Boolean)).toEqual(
      ['Smazaný'],
    );
    await expectCoherent(client);
  });

  it('souběžná smazání zadržená data nad strop nedostanou a počítadlo sedí s daty', async () => {
    const client = await ctx.signUp();
    const ids = [];
    for (let i = 0; i < 8; i += 1) ids.push((await client.createProject(`P${i}`)).id);
    const results = await Promise.all(
      ids.map((id) => send(client, 'DELETE', `/api/projects/${id}`)),
    );
    const done = results.filter((r) => r.statusCode === 200);
    expect(done.length).toBeGreaterThan(0);
    expect(done.length).toBeLessThan(8);
    expect(results.filter((r) => r.statusCode === 403)).toHaveLength(8 - done.length);
    expect((await usageOf(client)).retainedBytes).toBeLessThanOrEqual(quotas.retainedBytes);
    expect((await client.get('/api/trash')).data.items).toHaveLength(done.length);
    await expectCoherent(client);
  });
});

describe('části před-obrazu bez operace (TS46)', () => {
  const bigBefore = () =>
    Array.from({ length: 3 }, (_, i) => ({
      c: 'tasks',
      _id: `t${i}`,
      doc: { note: 'é'.repeat(1_800_000) },
    }));

  it('části, jejichž operaci smazal TTL dřív, zůstávají účtované až do vlastního vypršení', async () => {
    const client = await ctx.signUp();
    const ownerId = await me(client);
    const { id } = await client.createProject('P');
    const opId = uuid();
    // Operace (rodič) už neexistuje, části o hodinu delší TTL ano.
    const { chunkBytes } = await storeBefore(ctx.mongo.db, undefined, {
      opId,
      ownerId,
      expiresAt: new Date(Date.now() + 1e6),
      before: bigBefore(),
    });
    try {
      expect(chunkBytes).toBeGreaterThan(quotas.retainedBytes);
      expect((await measureRetention(ctx.mongo.db, ownerId)).retainedBytes).toBeGreaterThanOrEqual(
        chunkBytes,
      );

      // Přeměření (účet bez počítadel) sirotčí části započítá: místo se předčasně neuvolní.
      await ctx.mongo.db.collection('users').updateOne({ _id: ownerId }, { $unset: { usage: '' } });
      expectQuota(await client.delete(`/api/projects/${id}`), 'retainedBytes');
      expect((await client.get('/api/projects')).data.projects).toHaveLength(1);
    } finally {
      // TTL monitor smaže části; další přeměření je uvolní.
      await ctx.mongo.db.collection('opChunks').deleteMany({ ownerId });
    }
    await ctx.mongo.db.collection('users').updateOne({ _id: ownerId }, { $unset: { usage: '' } });
    expect((await client.delete(`/api/projects/${id}`)).statusCode).toBe(200);
    await expectCoherent(client);
  });

  it('migrace doplní velikost částí i sirotčích částí a operace dostane součet částí', async () => {
    const ownerId = uuid();
    const { db } = ctx.mongo;
    const at = new Date();
    const expiresAt = new Date(Date.now() + 1e6);
    await db.collection('users').insertOne({ _id: ownerId, email: `${uuid()}@test.cz`, opSeq: 1 });
    await db.collection('ops').insertOne({
      _id: 'legacy-chunked',
      ownerId,
      seq: 1,
      type: 'project.delete',
      at,
      expiresAt,
      projectIds: [],
      before: [],
      beforeChunks: 2,
      trash: {},
      undoneAt: null,
    });
    const chunk = (opId, index) => ({
      _id: `${opId}:${index}`,
      opId,
      ownerId,
      index,
      before: [{ c: 'tasks', _id: 'x', doc: null }],
      expiresAt,
    });
    await db
      .collection('opChunks')
      .insertMany([chunk('legacy-chunked', 0), chunk('legacy-chunked', 1), chunk('orphan', 0)]);

    await db.collection('migrations').deleteOne({ _id: 'ts46-retained-bytes' });
    await runMigrations(db);
    const chunks = await db.collection('opChunks').find({ ownerId }).toArray();
    expect(chunks.every((c) => c.retainedBytes > DOC_OVERHEAD_BYTES)).toBe(true);
    const op = await db.collection('ops').findOne({ _id: 'legacy-chunked' });
    expect(op.chunkBytes).toBe(
      chunks
        .filter((c) => c.opId === 'legacy-chunked')
        .reduce((sum, c) => sum + c.retainedBytes, 0),
    );
    expect((await measureRetention(db, ownerId)).retainedBytes).toBe(
      op.retainedBytes + chunks.reduce((sum, c) => sum + c.retainedBytes, 0),
    );
  });
});

describe('účtování skutečné velikosti (TS46)', () => {
  it('operace nese velikost celého dokumentu včetně projectIds a polí příkazu', async () => {
    const small = { _id: 'a', ownerId: 'o', projectIds: ['p'], before: [] };
    const large = { ...small, projectIds: Array.from({ length: 1_000 }, () => uuid()) };
    const extra = { ...small, note: 'x'.repeat(10_000) };
    expect(opRetainedBytes(large) - opRetainedBytes(small)).toBeGreaterThanOrEqual(36_000);
    expect(opRetainedBytes(extra) - opRetainedBytes(small)).toBeGreaterThanOrEqual(10_000);
  });

  it('uložená operace i části před-obrazu se účtují podle BSON dokumentů', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('P');
    const del = await client.delete(`/api/projects/${id}`);
    const op = await ctx.mongo.db.collection('ops').findOne({ _id: del.data.opId });
    const size = BSON.calculateObjectSize(op);
    // Rezerva na pole, která operace dostane později (`restoredAt`, `purgedAt`, `undoneAt`).
    expect(op.retainedBytes).toBeGreaterThanOrEqual(size + DOC_OVERHEAD_BYTES);
    expect(op.retainedBytes).toBeLessThanOrEqual(size + DOC_OVERHEAD_BYTES + 64);
    const later = { ...op, undoneAt: new Date(), restoredAt: new Date(), purgedAt: new Date() };
    expect(op.retainedBytes).toBeGreaterThanOrEqual(
      BSON.calculateObjectSize(later) + DOC_OVERHEAD_BYTES,
    );

    const entry = (n) => ({ c: 'tasks', _id: `t${n}`, doc: { note: 'é'.repeat(1_800_000) } });
    const before = [entry(1), entry(2), entry(3)];
    const { stored, chunkBytes } = await storeBefore(ctx.mongo.db, undefined, {
      opId: 'chunked',
      ownerId: 'o',
      expiresAt: new Date(Date.now() + 1e6),
      before,
    });
    try {
      const chunks = await ctx.mongo.db.collection('opChunks').find({ opId: 'chunked' }).toArray();
      expect(stored.beforeChunks).toBe(chunks.length);
      expect(chunks.length).toBeGreaterThan(1);
      expect(chunkBytes).toBe(chunks.reduce((sum, chunk) => sum + chunk.retainedBytes, 0));
      for (const chunk of chunks) {
        expect(chunk.retainedBytes).toBeGreaterThanOrEqual(docBytes(chunk));
        expect(chunk.retainedBytes).toBeLessThanOrEqual(docBytes(chunk) + 8);
      }
      expect(chunkBytes).toBeGreaterThan(before.length * 3_600_000);
    } finally {
      await ctx.mongo.db.collection('opChunks').deleteMany({ opId: 'chunked' });
    }
  });
});

describe('strop potvrzení příkazů (TS46)', () => {
  it('nad stropem klíčovaný příkaz selže, opakování uloženého klíče a příkazy bez klíče dál jdou', async () => {
    const client = await ctx.signUp();
    const keys = [key(), key(), key()];
    const payloads = keys.map(() => ({
      id: uuid(),
      name: 'P',
      sections: [{ id: uuid(), name: 'Úkoly' }],
    }));
    for (const [i, requestId] of keys.entries()) {
      const res = await send(client, 'POST', '/api/projects', payloads[i], requestId);
      expect(res.statusCode).toBe(200);
    }
    const over = await send(
      client,
      'POST',
      '/api/projects',
      { id: uuid(), name: 'N', sections: [{ id: uuid(), name: 'Úkoly' }] },
      key(),
    );
    expectQuota(over, 'receipts');
    expect((await client.get('/api/projects')).data.projects).toHaveLength(3);

    const replay = await send(client, 'POST', '/api/projects', payloads[0], keys[0]);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect((await client.createProject('Bez klíče')).res.statusCode).toBe(200);
    expect((await usageOf(client)).receipts).toBe(3);
    await expectCoherent(client);

    // Po vypršení potvrzení (TTL) jde klíčovaný příkaz znovu.
    await ctx.mongo.db.collection('commandReceipts').deleteMany({ ownerId: await me(client) });
    const again = await send(
      client,
      'POST',
      '/api/projects',
      { id: uuid(), name: 'N', sections: [{ id: uuid(), name: 'Úkoly' }] },
      key(),
    );
    expect(again.statusCode).toBe(200);
    await expectCoherent(client);
  });

  it('souběžné příkazy s klíčem strop nepřekročí', async () => {
    const client = await ctx.signUp();
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        send(
          client,
          'POST',
          '/api/projects',
          { id: uuid(), name: 'P', sections: [{ id: uuid(), name: 'Úkoly' }] },
          key(),
        ),
      ),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(quotas.receipts);
    expect(results.filter((r) => r.statusCode === 403)).toHaveLength(8 - quotas.receipts);
    expect(
      await ctx.mongo.db
        .collection('commandReceipts')
        .countDocuments({ ownerId: await me(client) }),
    ).toBe(quotas.receipts);
    await expectCoherent(client);
  });
});

describe('migrace ts46-retained-bytes', () => {
  it('doplní velikosti, uklidí nepotřebné operace a přepočte počítadla', async () => {
    const ownerId = uuid();
    const { db } = ctx.mongo;
    const entry = { c: 'tasks', _id: uuid(), doc: null };
    const base = { ownerId, at: new Date(), expiresAt: new Date(Date.now() + 86_400_000) };
    await db.collection('users').insertOne({
      _id: ownerId,
      email: `${uuid()}@test.cz`,
      opSeq: 4,
      usage: { projects: 0, sections: 0, tasks: 0, noteBytes: 0 },
    });
    await db.collection('ops').insertMany([
      { ...base, _id: 'old', seq: 1, type: 'task.update', before: [entry] },
      { ...base, _id: 'trash', seq: 2, type: 'task.delete', before: [entry], trash: {} },
      { ...base, _id: 'purged', seq: 3, type: 'task.delete', before: [], purgedAt: new Date() },
      { ...base, _id: 'latest', seq: 4, type: 'task.update', before: [entry] },
    ]);
    await db.collection('commandReceipts').insertMany([
      { _id: `${ownerId}:1`, ownerId, expiresAt: base.expiresAt },
      { _id: `${ownerId}:2`, ownerId, expiresAt: base.expiresAt },
    ]);

    await db.collection('migrations').deleteOne({ _id: 'ts46-retained-bytes' });
    expect(await runMigrations(db)).toEqual(['ts46-retained-bytes']);

    const ids = (await db.collection('ops').find({ ownerId }).sort({ seq: 1 }).toArray()).map(
      (op) => op._id,
    );
    expect(ids).toEqual(['trash', 'latest']);
    const trash = await db.collection('ops').findOne({ _id: 'trash' });
    expect(trash.retainedBytes).toBeGreaterThan(DOC_OVERHEAD_BYTES);
    const { usage } = await db.collection('users').findOne({ _id: ownerId });
    const latest = await db.collection('ops').findOne({ _id: 'latest' });
    expect(usage).toMatchObject({
      retainedBytes: trash.retainedBytes + latest.retainedBytes,
      receipts: 2,
    });
    // Podruhé nic nezmění.
    await db.collection('migrations').deleteOne({ _id: 'ts46-retained-bytes' });
    await runMigrations(db);
    expect((await db.collection('users').findOne({ _id: ownerId })).usage).toEqual(usage);
  });
});

describe('trvale smazaná poslední položka (TS50)', () => {
  it('značka po sobě nenechá název ani souhrn, počítadlo sedí a „Zpět“ vrací UNDO_STALE', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('Tajný projekt');
    const del = await client.delete(`/api/projects/${id}`);
    const ops = ctx.mongo.db.collection('ops');
    const before = await ops.findOne({ _id: del.data.opId });
    expect(before.trash).toMatchObject({ title: 'Tajný projekt' });

    expect((await client.delete(`/api/trash/${del.data.opId}`)).statusCode).toBe(204);

    const marker = await ops.findOne({ _id: del.data.opId });
    expect(marker).toMatchObject({ before: [], purgedAt: expect.any(Date) });
    expect(marker).not.toHaveProperty('trash');
    expect(JSON.stringify(marker)).not.toContain('Tajný projekt');
    expect(marker.retainedBytes).toBeLessThan(before.retainedBytes);
    expect((await usageOf(client)).retainedBytes).toBe(marker.retainedBytes);
    await expectCoherent(client);

    expect((await client.get('/api/trash')).data.items).toEqual([]);
    const undo = await client.post(`/api/ops/${del.data.opId}/undo`);
    expect(undo.statusCode).toBe(409);
    expect(undo.data.code).toBe('UNDO_STALE');
  });

  it('vyprázdnění koše odstraní souhrn i z poslední položky a starší smaže celé', async () => {
    const client = await ctx.signUp();
    await cycle(client, 'První');
    await cycle(client, 'Druhá');
    expect((await client.delete('/api/trash')).data.purged).toBe(2);
    const ops = await ctx.mongo.db
      .collection('ops')
      .find({ ownerId: await me(client) })
      .toArray();
    expect(ops).toHaveLength(1);
    expect(JSON.stringify(ops[0])).not.toMatch(/První|Druhá/);
    await expectCoherent(client);
  });

  it('migrace ts50-purged-trash-summary odstraní souhrn ze starších značek a přepočte počítadlo; ts13 ho neobnoví', async () => {
    const client = await ctx.signUp();
    const ownerId = await me(client);
    const { id } = await client.createProject('Starý název');
    const del = await client.delete(`/api/projects/${id}`);
    expect((await client.delete(`/api/trash/${del.data.opId}`)).statusCode).toBe(204);
    // Stav před TS50: značka s popisem a s jeho velikostí v počítadlech.
    const { db } = ctx.mongo;
    const ops = db.collection('ops');
    const marker = await ops.findOne({ _id: del.data.opId });
    const trash = { kind: 'project', title: 'Starý název', counts: {}, projectId: id };
    const retainedBytes = opRetainedBytes({ ...marker, trash });
    await ops.updateOne({ _id: marker._id }, { $set: { trash, retainedBytes } });
    await db
      .collection('users')
      .updateOne({ _id: ownerId }, { $set: { 'usage.retainedBytes': retainedBytes } });

    await db.collection('migrations').deleteOne({ _id: 'ts50-purged-trash-summary' });
    expect(await runMigrations(db)).toEqual(['ts50-purged-trash-summary']);
    const stripped = await ops.findOne({ _id: marker._id });
    expect(stripped).not.toHaveProperty('trash');
    expect(stripped.retainedBytes).toBe(marker.retainedBytes);
    await expectCoherent(client);

    await db.collection('migrations').deleteOne({ _id: 'ts13-trash-summary' });
    expect(await runMigrations(db)).toEqual(['ts13-trash-summary']);
    expect(await ops.findOne({ _id: marker._id })).not.toHaveProperty('trash');
  });
});
