import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

/** N29: kopie úkolu s podstromem (`POST /api/tasks/:id/duplicate`). Malé kvóty kvůli TS6. */
const ctx = useApp({ quotas: { tasksPerProject: 7 } });

/** Projekt s úkolem A › (A1 ✓, A2) a úkolem B. */
async function seed() {
  const client = await ctx.signUp();
  const project = await client.createProject('Byt');
  const a = await client.createTask(project.sectionId, 'A', {
    due: '2026-12-24',
    priority: 'high',
  });
  const a1 = await client.createTask(project.sectionId, 'A1', { parentId: a });
  const a2 = await client.createTask(project.sectionId, 'A2', { parentId: a });
  await client.post(`/api/tasks/${a1}/complete`);
  const b = await client.createTask(project.sectionId, 'B');
  return { client, project, a, a1, a2, b };
}

const topTitles = (data) =>
  data.tasks
    .filter((t) => t.parentId === null)
    .sort((x, y) => (x.rank < y.rank ? -1 : 1))
    .map((t) => t.title);

describe('task.duplicate (N29)', () => {
  it('copies the subtree after the original as open tasks with the given ids; undo removes it', async () => {
    const { client, project, a, a1, a2 } = await seed();
    const ids = { [a]: uuid(), [a1]: uuid(), [a2]: uuid() };
    const res = await client.post(`/api/tasks/${a}/duplicate`, { ids });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.data.opId).toEqual(expect.any(String));

    let data = await client.project(project.id);
    expect(topTitles(data)).toEqual(['A', 'A', 'B']);
    const copies = data.tasks.filter((t) => Object.values(ids).includes(t._id));
    expect(copies).toHaveLength(3);
    expect(copies.every((t) => t.done === false && t.doneAt === null)).toBe(true);
    expect(data.tasks.find((t) => t._id === ids[a])).toMatchObject({
      due: '2026-12-24',
      priority: 'high',
    });
    expect(data.tasks.find((t) => t._id === ids[a1]).parentId).toBe(ids[a]);

    expect((await client.post(`/api/ops/${res.data.opId}/undo`)).statusCode).toBe(200);
    data = await client.project(project.id);
    expect(topTitles(data)).toEqual(['A', 'B']);
    expect(data.tasks).toHaveLength(4);
  });

  it('checks the quota per project before anything is written (TS6)', async () => {
    const { client, project, a, a1, a2, b } = await seed();
    // 4 úkoly + kopie B = 5, kopie A (3 úkoly) by byla 8 > 7.
    expect(
      (await client.post(`/api/tasks/${b}/duplicate`, { ids: { [b]: uuid() } })).statusCode,
    ).toBe(200);
    const over = await client.post(`/api/tasks/${a}/duplicate`, {
      ids: { [a]: uuid(), [a1]: uuid(), [a2]: uuid() },
    });
    expect(over.statusCode).toBe(403);
    expect(over.data.code).toBe('QUOTA_EXCEEDED');
    expect((await client.project(project.id)).tasks).toHaveLength(5);
  });

  it('is rejected in an archived section and an archived project (409)', async () => {
    const { client, project, b } = await seed();
    const other = await client.createSection(project.id, 'Staré');
    const old = await client.createTask(other, 'Starý');
    await client.post(`/api/sections/${other}/archive`);
    const inSection = await client.post(`/api/tasks/${old}/duplicate`, { ids: { [old]: uuid() } });
    expect(inSection.statusCode).toBe(409);
    expect(inSection.data.code).toBe('SECTION_ARCHIVED');

    await client.post(`/api/projects/${project.id}/archive`);
    const inProject = await client.post(`/api/tasks/${b}/duplicate`, { ids: { [b]: uuid() } });
    expect(inProject.statusCode).toBe(409);
    expect(inProject.data.code).toBe('PROJECT_ARCHIVED');
  });

  it('another account cannot duplicate the task (I8)', async () => {
    const { b } = await seed();
    const stranger = await ctx.signUp();
    const res = await stranger.post(`/api/tasks/${b}/duplicate`, { ids: { [b]: uuid() } });
    expect(res.statusCode).toBe(404);
  });
});
