import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();

/** Pořízení „otisku“ projektu bez polí, která se při undo legitimně mění. */
const snapshot = async (client, projectId) => {
  const res = await client.get(`/api/projects/${projectId}`);
  if (res.statusCode !== 200) return null;
  const { project, sections, tasks } = res.data;
  const strip = ({ updatedAt: _u, ...doc }) => doc;
  const { rev: _rev, ...rest } = strip(project);
  const byId = (a, b) => (a._id < b._id ? -1 : 1);
  return {
    project: rest,
    sections: sections.map(strip).sort(byId),
    tasks: tasks.map(strip).sort(byId),
  };
};

describe('undo (UC-14, I9)', () => {
  /** Projekt s oddílem, rodičem, dítětem a dalším úkolem. */
  const seed = async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Undo');
    const parent = await client.createTask(sectionId, 'Rodič', { due: '2026-12-24' });
    const child = await client.createTask(sectionId, 'Dítě', { parentId: parent });
    const other = await client.createTask(sectionId, 'Jiný');
    return { client, id, sectionId, parent, child, other };
  };

  const undo = (client, res) => client.post(`/api/ops/${res.data.opId}/undo`);

  it.each([
    ['complete', (s) => s.client.post(`/api/tasks/${s.parent}/complete`)],
    ['update', (s) => s.client.patch(`/api/tasks/${s.parent}`, { title: 'Jinak', due: null })],
    [
      'move',
      (s) =>
        s.client.post(`/api/tasks/${s.other}/move`, { sectionId: s.sectionId, parentId: s.child }),
    ],
    ['delete task subtree', (s) => s.client.delete(`/api/tasks/${s.parent}`)],
    ['rename project', (s) => s.client.patch(`/api/projects/${s.id}`, { name: 'Nový název' })],
    ['archive project', (s) => s.client.post(`/api/projects/${s.id}/archive`)],
    ['delete project', (s) => s.client.delete(`/api/projects/${s.id}`)],
  ])('restores the exact previous state after %s', async (_name, action) => {
    const s = await seed();
    const before = await snapshot(s.client, s.id);
    const res = await action(s);
    expect(res.statusCode).toBe(200);
    expect(await snapshot(s.client, s.id)).not.toEqual(before);

    const undone = await undo(s.client, res);
    expect(undone.statusCode).toBe(200);
    expect(undone.data.projectIds).toContain(s.id);
    expect(await snapshot(s.client, s.id)).toEqual(before);
  });

  it('undo of a create removes the created documents', async () => {
    const client = await ctx.signUp();
    const { id, res } = await client.createProject();
    const undone = await client.post(`/api/ops/${res.data.opId}/undo`);
    expect(undone.data.changes.projects.remove).toEqual([id]);
    expect((await client.get(`/api/projects/${id}`)).statusCode).toBe(404);
  });

  it('only the latest operation can be undone, and only once', async () => {
    const s = await seed();
    const first = await s.client.post(`/api/tasks/${s.other}/complete`);
    const second = await s.client.patch(`/api/tasks/${s.parent}`, { note: 'x' });

    expect((await undo(s.client, first)).data.code).toBe('UNDO_STALE');
    expect((await undo(s.client, second)).statusCode).toBe(200);
    expect((await undo(s.client, second)).data.code).toBe('UNDO_STALE');
  });

  it('collapsing a section does not break undo of the previous change', async () => {
    const s = await seed();
    const res = await s.client.post(`/api/tasks/${s.other}/complete`);
    await s.client.patch(`/api/sections/${s.sectionId}`, { collapsed: true });
    expect((await undo(s.client, res)).statusCode).toBe(200);
  });

  it('keeps the project revision growing after undo', async () => {
    const s = await seed();
    const res = await s.client.patch(`/api/projects/${s.id}`, { name: 'X' });
    const revAfterRename = res.data.rev[s.id];
    const undone = await undo(s.client, res);
    expect(undone.data.changes.projects.upsert[0].rev).toBeGreaterThan(revAfterRename);
  });
});

describe('owner isolation (I8)', () => {
  it('another user cannot read or change foreign data and gets 404', async () => {
    const owner = await ctx.signUp();
    const intruder = await ctx.signUp();
    const { id, sectionId } = await owner.createProject('Tajné');
    const task = await owner.createTask(sectionId, 'Tajný úkol');
    const op = await owner.post(`/api/tasks/${task}/complete`);

    expect((await intruder.get(`/api/projects/${id}`)).statusCode).toBe(404);
    expect((await intruder.post(`/api/tasks/${task}/reopen`)).statusCode).toBe(404);
    expect((await intruder.delete(`/api/projects/${id}`)).statusCode).toBe(404);
    expect((await intruder.patch(`/api/sections/${sectionId}`, { name: 'x' })).statusCode).toBe(
      404,
    );
    const create = await intruder.post('/api/tasks', {
      id: uuid(),
      sectionId,
      parentId: null,
      title: 'x',
    });
    expect(create.statusCode).toBe(404);
    expect((await intruder.post(`/api/ops/${op.data.opId}/undo`)).data.code).toBe('UNDO_STALE');
    expect((await intruder.get('/api/projects')).data.projects).toEqual([]);

    expect((await owner.task(id, task)).done).toBe(true);
  });

  it('a client-chosen id that already belongs to someone else is rejected, never overwritten', async () => {
    const owner = await ctx.signUp();
    const intruder = await ctx.signUp();
    const { sectionId } = await owner.createProject();
    const task = await owner.createTask(sectionId, 'Původní');
    const own = await intruder.createProject();
    const res = await intruder.post('/api/tasks', {
      id: task,
      sectionId: own.sectionId,
      parentId: null,
      title: 'Přepis',
    });
    expect(res.statusCode).toBe(409);
    const doc = await ctx.mongo.db.collection('tasks').findOne({ _id: task });
    expect(doc.title).toBe('Původní');
  });
});

describe('concurrent writes (transactions + rev)', () => {
  it('parallel inserts into one section all succeed with distinct ranks', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    const results = await Promise.all(
      Array.from({ length: 15 }, (_, i) =>
        client.post('/api/tasks', { id: uuid(), sectionId, parentId: null, title: `Úkol ${i}` }),
      ),
    );
    expect(results.every((r) => r.statusCode === 200)).toBe(true);
    const { tasks } = await client.project(id);
    expect(new Set(tasks.map((t) => t.rank)).size).toBe(15);
  });

  it('completing a parent while a subtask is added keeps I4 (no write skew)', async () => {
    for (let round = 0; round < 5; round += 1) {
      const client = await ctx.signUp();
      const { id, sectionId } = await client.createProject();
      const parent = await client.createTask(sectionId, 'Rodič');
      await Promise.all([
        client.post(`/api/tasks/${parent}/complete`),
        client.post('/api/tasks', { id: uuid(), sectionId, parentId: parent, title: 'Nový' }),
      ]);
      const { tasks } = await client.project(id);
      const parentDoc = tasks.find((t) => t._id === parent);
      const children = tasks.filter((t) => t.parentId === parent);
      if (parentDoc.done) expect(children.every((c) => c.done)).toBe(true);
    }
  });
});
