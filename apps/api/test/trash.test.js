import { describe, expect, it } from 'vitest';
import { useApp } from './helpers.js';

const ctx = useApp();
const DAY = 86_400_000;

async function seed() {
  const client = await ctx.signUp();
  const { id, sectionId } = await client.createProject('Byt');
  const parent = await client.createTask(sectionId, 'Dlažba');
  await client.createTask(sectionId, 'Změřit', { parentId: parent });
  await client.createTask(sectionId, 'Jiný');
  return { client, projectId: id, sectionId, parent };
}

const trash = async (client) => (await client.get('/api/trash')).data.items;

describe('trash (N6)', () => {
  it('lists deletions newest first with what and where, kept for 30 days', async () => {
    const { client, projectId, sectionId, parent } = await seed();
    const backlog = await client.createSection(projectId, 'Backlog');
    await client.delete(`/api/tasks/${parent}`);
    await client.delete(`/api/sections/${backlog}`);

    const items = await trash(client);
    expect(items.map((i) => [i.kind, i.title])).toEqual([
      ['section', 'Backlog'],
      ['task', 'Dlažba'],
    ]);
    expect(items[1]).toMatchObject({
      projectName: 'Byt',
      sectionName: 'Úkoly',
      counts: { tasks: 1, subtasks: 1 },
    });
    const kept = Date.parse(items[1].expiresAt) - Date.parse(items[1].deletedAt);
    expect(kept).toBe(30 * DAY);
    expect(sectionId).toBeTruthy();
  });

  it('other operations still expire after 24 hours', async () => {
    const { client, parent } = await seed();
    const res = await client.post(`/api/tasks/${parent}/complete`);
    const op = await ctx.mongo.db.collection('ops').findOne({ _id: res.data.opId });
    expect(op.expiresAt - op.at).toBe(DAY);
  });

  it('restores a deleted task with its subtree long after other changes, and undo puts it back', async () => {
    const { client, projectId, parent } = await seed();
    await client.delete(`/api/tasks/${parent}`);
    // Mezitím jiné změny: „Zpět“ smazání už nejde, koš ano.
    const other = (await client.project(projectId)).tasks[0]._id;
    await client.post(`/api/tasks/${other}/complete`);

    const [item] = await trash(client);
    const res = await client.post(`/api/trash/${item.opId}/restore`);
    expect(res.statusCode).toBe(200);
    expect(res.data.projectIds).toEqual([projectId]);
    expect((await client.project(projectId)).tasks.map((t) => t.title).sort()).toEqual([
      'Dlažba',
      'Jiný',
      'Změřit',
    ]);
    expect(await trash(client)).toEqual([]);

    // Obnovení je operace: „Zpět“ položku znovu smaže a vrátí do koše.
    await client.post(`/api/ops/${res.data.opId}/undo`);
    expect((await client.project(projectId)).tasks.map((t) => t.title)).toEqual(['Jiný']);
    expect((await trash(client)).map((i) => i.title)).toEqual(['Dlažba']);
  });

  it('restores a deleted project including sections and tasks', async () => {
    const { client, projectId } = await seed();
    await client.delete(`/api/projects/${projectId}`);
    const [item] = await trash(client);
    expect(item).toMatchObject({
      kind: 'project',
      title: 'Byt',
      counts: { sections: 1, tasks: 3 },
    });
    await client.post(`/api/trash/${item.opId}/restore`);
    const restored = await client.project(projectId);
    expect(restored.project.name).toBe('Byt');
    expect(restored.tasks).toHaveLength(3);
  });

  it('explains why a task cannot come back while its project is deleted', async () => {
    const { client, projectId, parent } = await seed();
    await client.delete(`/api/tasks/${parent}`);
    await client.delete(`/api/projects/${projectId}`);
    const items = await trash(client);
    const task = items.find((i) => i.kind === 'task');
    expect(task.projectName).toBeNull();
    const res = await client.post(`/api/trash/${task.opId}/restore`);
    expect(res.statusCode).toBe(409);
    expect(res.data.code).toBe('TRASH_TARGET_MISSING');

    // Po obnovení projektu už úkol obnovit jde.
    await client.post(`/api/trash/${items.find((i) => i.kind === 'project').opId}/restore`);
    expect((await client.post(`/api/trash/${task.opId}/restore`)).statusCode).toBe(200);
  });

  it('an item undone with Zpět is not in the trash, and cannot be restored twice', async () => {
    const { client, parent } = await seed();
    const del = await client.delete(`/api/tasks/${parent}`);
    await client.post(`/api/ops/${del.data.opId}/undo`);
    expect(await trash(client)).toEqual([]);
    expect((await client.post(`/api/trash/${del.data.opId}/restore`)).statusCode).toBe(404);
  });

  it('purges one item or the whole trash; purged items cannot be undone either', async () => {
    const { client, projectId, parent } = await seed();
    const del = await client.delete(`/api/tasks/${parent}`);
    const section = await client.createSection(projectId, 'Backlog');
    await client.delete(`/api/sections/${section}`);

    const items = await trash(client);
    expect((await client.delete(`/api/trash/${items[1].opId}`)).statusCode).toBe(204);
    expect((await trash(client)).map((i) => i.title)).toEqual(['Backlog']);
    expect((await client.post(`/api/ops/${del.data.opId}/undo`)).data.code).toBe('UNDO_STALE');

    const all = await client.delete('/api/trash');
    expect(all.data.purged).toBe(1);
    expect(await trash(client)).toEqual([]);
    // Poslední operace (smazání oddílu) je trvale smazaná, „Zpět“ ji nevrátí.
    const last = await ctx.mongo.db.collection('ops').find({}).sort({ seq: -1 }).limit(1).next();
    expect((await client.post(`/api/ops/${last._id}/undo`)).data.code).toBe('UNDO_STALE');
  });

  it('keeps trash private (I8)', async () => {
    const { client, parent } = await seed();
    await client.delete(`/api/tasks/${parent}`);
    const [item] = await trash(client);
    const other = await ctx.signUp();
    expect(await trash(other)).toEqual([]);
    expect((await other.post(`/api/trash/${item.opId}/restore`)).statusCode).toBe(404);
    expect((await other.delete(`/api/trash/${item.opId}`)).statusCode).toBe(404);
  });

  it('migrates old operations to the expiresAt TTL (24 h after `at`)', async () => {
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
    const { ensureIndexes } = await import('../src/db/mongo.js');
    await ensureIndexes(ctx.mongo.db);
    expect((await ops.findOne({ _id: 'legacy' })).expiresAt).toEqual(new Date(at.getTime() + DAY));
    const indexes = await ops.indexes();
    expect(indexes.find((i) => i.name === 'expiresAt_1').expireAfterSeconds).toBe(0);
  });
});
