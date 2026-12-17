import { MAX_BULK_TASKS } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

/** F4: hromadné akce (`/api/tasks/bulk/…`): jedna operace, „Zpět“, koš, opakované odeslání. */
const ctx = useApp();

/** Projekt Byt: Úkoly (A › A1, B, C), Backlog (prázdný). */
async function seed() {
  const client = await ctx.signUp();
  const project = await client.createProject('Byt');
  const backlog = await client.createSection(project.id, 'Backlog');
  const a = await client.createTask(project.sectionId, 'A');
  const a1 = await client.createTask(project.sectionId, 'A1', { parentId: a });
  const b = await client.createTask(project.sectionId, 'B', { priority: 'high' });
  const c = await client.createTask(project.sectionId, 'C');
  return { client, project, backlog, a, a1, b, c };
}

const byTitle = (data) => Object.fromEntries(data.tasks.map((t) => [t.title, t]));
const topTitles = (data, sectionId) =>
  data.tasks
    .filter((t) => t.sectionId === sectionId && t.parentId === null)
    .sort((x, y) => (x.rank < y.rank ? -1 : 1))
    .map((t) => t.title);

describe('F4 hromadné akce přes API', () => {
  it('dokončení je jedna operace a „Zpět“ vrátí celou skupinu', async () => {
    const { client, project, a, b } = await seed();
    const res = await client.post('/api/tasks/bulk/complete', { ids: [a, b] });
    expect(res.statusCode, res.body).toBe(200);
    let tasks = byTitle(await client.project(project.id));
    expect([tasks.A.done, tasks.A1.done, tasks.B.done, tasks.C.done]).toEqual([
      true,
      true,
      true,
      false,
    ]);

    expect((await client.post(`/api/ops/${res.data.opId}/undo`)).statusCode).toBe(200);
    tasks = byTitle(await client.project(project.id));
    expect([tasks.A.done, tasks.A1.done, tasks.B.done]).toEqual([false, false, false]);
  });

  it('přesun zachová pořadí a podstromy; „Zpět“ vrátí všechny úkoly na původní místa', async () => {
    const { client, project, backlog, a, a1, c } = await seed();
    const before = await client.project(project.id);
    const res = await client.post('/api/tasks/bulk/move', { ids: [c, a1, a], sectionId: backlog });
    expect(res.statusCode, res.body).toBe(200);
    const after = await client.project(project.id);
    expect(topTitles(after, backlog)).toEqual(['C', 'A']);
    expect(byTitle(after).A1).toMatchObject({ sectionId: backlog, parentId: a });

    await client.post(`/api/ops/${res.data.opId}/undo`);
    const undone = await client.project(project.id);
    expect(topTitles(undone, project.sectionId)).toEqual(topTitles(before, project.sectionId));
    expect(byTitle(undone).A1).toMatchObject({ sectionId: project.sectionId, parentId: a });
  });

  it('priorita a termín u všech vybraných úkolů včetně pod-úkolů', async () => {
    const { client, project, a1, b } = await seed();
    const res = await client.post('/api/tasks/bulk/update', {
      ids: [a1, b],
      priority: 'low',
      due: '2026-12-24',
    });
    expect(res.statusCode, res.body).toBe(200);
    const tasks = byTitle(await client.project(project.id));
    expect(tasks.A1).toMatchObject({ priority: 'low', due: '2026-12-24' });
    expect(tasks.B).toMatchObject({ priority: 'low', due: '2026-12-24' });
    expect(tasks.A).toMatchObject({ priority: 'none', due: null });
  });

  it('smazání je jedna položka koše; obnovení vrátí všechny úkoly, „Zpět“ smazání také', async () => {
    const { client, project, a, b } = await seed();
    const res = await client.post('/api/tasks/bulk/delete', { ids: [a, b] });
    expect(res.statusCode, res.body).toBe(200);
    expect(topTitles(await client.project(project.id), project.sectionId)).toEqual(['C']);

    const [item] = (await client.get('/api/trash')).data.items;
    expect(item).toMatchObject({
      kind: 'tasks',
      title: 'A',
      counts: { sections: 0, tasks: 2, subtasks: 1 },
      projectName: 'Byt',
      sectionName: 'Úkoly',
    });
    expect((await client.post(`/api/trash/${item.opId}/restore`)).statusCode).toBe(200);
    expect(topTitles(await client.project(project.id), project.sectionId)).toEqual(['A', 'B', 'C']);
    expect((await client.get('/api/trash')).data.items).toHaveLength(0);

    // „Zpět“ samotného smazání (bez koše) vrátí totéž.
    const again = await client.post('/api/tasks/bulk/delete', { ids: [a, b] });
    await client.post(`/api/ops/${again.data.opId}/undo`);
    expect((await client.project(project.id)).tasks).toHaveLength(4);
  });

  it('opakované odeslání se stejným klíčem (offline fronta) se neprovede podruhé', async () => {
    const { client, project, backlog, a, b } = await seed();
    const send = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/tasks/bulk/move',
        payload: { ids: [a, b], sectionId: backlog },
        headers: { cookie: client.cookie, 'idempotency-key': requestId },
      });
    const requestId = `${Date.now()}:${uuid()}`;
    const first = await send();
    expect(first.statusCode, first.body).toBe(200);
    const rev = (await client.project(project.id)).project.rev;
    const second = await send();
    expect(second.statusCode).toBe(200);
    expect(JSON.parse(second.body).opId).toBe(JSON.parse(first.body).opId);
    const data = await client.project(project.id);
    expect(data.project.rev).toBe(rev);
    expect(topTitles(data, backlog)).toEqual(['A', 'B']);
  });

  it('odmítne výběr z více projektů, cizí úkoly, prázdný a příliš dlouhý výběr', async () => {
    const { client, project, a, b } = await seed();
    const other = await client.createProject('Chata');
    const x = await client.createTask(other.sectionId, 'X');
    const mixed = await client.post('/api/tasks/bulk/complete', { ids: [a, x] });
    expect(mixed.statusCode).toBe(400);
    expect(mixed.data.code).toBe('VALIDATION');

    const stranger = await ctx.signUp();
    const foreign = await stranger.post('/api/tasks/bulk/delete', { ids: [a, b] });
    expect(foreign.statusCode).toBe(404);

    expect((await client.post('/api/tasks/bulk/delete', { ids: [] })).statusCode).toBe(400);
    const tooMany = Array.from({ length: MAX_BULK_TASKS + 1 }, () => uuid());
    expect((await client.post('/api/tasks/bulk/delete', { ids: tooMany })).statusCode).toBe(400);
    expect((await client.project(project.id)).tasks).toHaveLength(4);
  });
});
