import { LIMITS, rankAfter } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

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

  it('N30: an archived section goes to the trash and comes back still archived, with its tasks', async () => {
    const { client, projectId } = await seed();
    const old = await client.createSection(projectId, 'Staré');
    const oldParent = await client.createTask(old, 'Rozpracované');
    const oldChild = await client.createTask(old, 'Podúkol', { parentId: oldParent });
    expect((await client.post(`/api/sections/${old}/archive`)).statusCode).toBe(200);

    const deleted = await client.delete(`/api/sections/${old}`);
    expect(deleted.statusCode).toBe(200);
    const before = await client.project(projectId);
    expect(before.sections.map((s) => s._id)).not.toContain(old);
    expect(before.tasks.map((t) => t._id)).not.toContain(oldParent);

    const [item] = await trash(client);
    expect(item).toMatchObject({
      kind: 'section',
      title: 'Staré',
      projectName: 'Byt',
      counts: { tasks: 1, subtasks: 1 },
    });

    const restored = await client.post(`/api/trash/${item.opId}/restore`);
    expect(restored.statusCode).toBe(200);
    const after = await client.project(projectId);
    const section = after.sections.find((s) => s._id === old);
    expect(section.archivedAt).toEqual(expect.any(String));
    expect(
      after.tasks
        .filter((t) => t.sectionId === old)
        .map((t) => t._id)
        .sort(),
    ).toEqual([oldParent, oldChild].sort());
    expect(await trash(client)).toEqual([]);

    // Úkoly jsou pořád jen pro čtení.
    for (const id of [oldParent, oldChild]) {
      const edit = await client.patch(`/api/tasks/${id}`, { title: 'Změna' });
      expect(edit.statusCode).toBe(409);
      expect(edit.data.code).toBe('SECTION_ARCHIVED');
    }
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
});

describe('velký před-obraz (TS13)', () => {
  /** Projekt nad limitem dokumentu: 320 úkolů s plnou poznámkou (€ = 3 bajty, ~60 kB na úkol). */
  async function bigProject(client, count = 320) {
    const { id: projectId, sectionId } = await client.createProject('Archiv');
    const ownerId = (await client.get('/api/auth/me')).data.user.id;
    const note = '€'.repeat(LIMITS.note);
    const now = new Date();
    const tasks = [];
    let last = null;
    for (let i = 0; i < count; i += 1) {
      last = { _id: uuid(), rank: rankAfter(last ? [last] : [], undefined) };
      tasks.push({
        ...last,
        ownerId,
        projectId,
        sectionId,
        parentId: null,
        title: `Úkol ${i}`,
        done: false,
        doneAt: null,
        priority: 'none',
        due: null,
        note,
        createdAt: now,
        updatedAt: now,
      });
    }
    const { db } = ctx.mongo;
    await db.collection('tasks').insertMany(tasks);
    // Úkoly mimo API: počítadla kvót se při další změně změří znovu (TS6).
    await db.collection('users').updateOne({ _id: ownerId }, { $unset: { usage: '' } });
    return { projectId, note };
  }

  it('smaže projekt nad 16 MB, vrátí ho „Zpět“, obnoví z koše a trvale smaže i s částmi', async () => {
    const client = await ctx.signUp();
    const { projectId, note } = await bigProject(client);
    const ops = ctx.mongo.db.collection('ops');
    const chunks = ctx.mongo.db.collection('opChunks');

    const del = await client.delete(`/api/projects/${projectId}`);
    expect(del.statusCode).toBe(200);
    const op = await ops.findOne({ _id: del.data.opId });
    expect(op.before).toEqual([]);
    expect(op.beforeChunks).toBeGreaterThan(4);
    expect(op.trash).toEqual({
      kind: 'project',
      title: 'Archiv',
      counts: { sections: 1, tasks: 320, subtasks: 0 },
      projectId,
      sectionId: null,
    });
    expect(await chunks.countDocuments({ opId: op._id })).toBe(op.beforeChunks);
    const chunk = await chunks.findOne({ opId: op._id });
    expect(chunk.expiresAt > op.expiresAt).toBe(true);

    // „Zpět“ složí před-obraz z částí.
    expect((await client.post(`/api/ops/${op._id}/undo`)).statusCode).toBe(200);
    expect((await client.project(projectId)).tasks).toHaveLength(320);

    // Znovu smazat a obnovit z koše (seznam koše před-obraz nečte).
    const again = await client.delete(`/api/projects/${projectId}`);
    const [item] = await trash(client);
    expect(item).toMatchObject({ opId: again.data.opId, kind: 'project', title: 'Archiv' });
    expect((await client.post(`/api/trash/${item.opId}/restore`)).statusCode).toBe(200);
    const restored = await client.project(projectId);
    expect(restored.tasks).toHaveLength(320);
    expect(restored.tasks.every((task) => task.note === note)).toBe(true);

    // Trvalé smazání zahodí i části před-obrazu.
    const third = await client.delete(`/api/projects/${projectId}`);
    expect((await client.delete(`/api/trash/${third.data.opId}`)).statusCode).toBe(204);
    expect(await chunks.countDocuments({ opId: third.data.opId })).toBe(0);
    const purged = await ops.findOne({ _id: third.data.opId });
    expect(purged.beforeChunks).toBeUndefined();
    expect((await client.post(`/api/ops/${third.data.opId}/undo`)).data.code).toBe('UNDO_STALE');

    // TS46: po obnově a další operaci se uvolní i části zdrojového smazání a zadržená data
    // účtu zůstanou jen na značce poslední operace.
    const ownerId = op.ownerId;
    expect(await chunks.countDocuments({ ownerId })).toBe(0);
    expect(await ops.countDocuments({ _id: again.data.opId })).toBe(0);
    const { usage } = await ctx.mongo.db.collection('users').findOne({ _id: ownerId });
    expect(usage.retainedBytes).toBeLessThan(10_000);
    const gone = await client.delete('/api/auth/account', { password: 'heslo-123' });
    expect(gone.statusCode).toBe(204);
    expect(await chunks.countDocuments({ ownerId })).toBe(0);
  });

  it('malý před-obraz zůstává v operaci', async () => {
    const { client, parent } = await seed();
    const del = await client.delete(`/api/tasks/${parent}`);
    const op = await ctx.mongo.db.collection('ops').findOne({ _id: del.data.opId });
    expect(op.beforeChunks).toBeUndefined();
    expect(op.before).toHaveLength(2);
  });
});
