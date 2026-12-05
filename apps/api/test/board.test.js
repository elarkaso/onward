import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();
const TODAY = '2026-12-04';

/** Kanban přes HTTP: Backlog · Týden · Hotovo (oddíl pro dokončené), nástěnka. */
async function kanban(client) {
  const id = uuid();
  const sections = { backlog: uuid(), week: uuid(), done: uuid() };
  const res = await client.post('/api/projects', {
    id,
    name: 'Kanban',
    sections: [
      { id: sections.backlog, name: 'Backlog' },
      { id: sections.week, name: 'Týden' },
      { id: sections.done, name: 'Hotovo' },
    ],
    view: 'board',
    doneSectionId: sections.done,
  });
  expect(res.statusCode).toBe(200);
  return { id, sections };
}

describe('N15 project.create with sections', () => {
  it('stores all sections, the view and the done section', async () => {
    const client = await ctx.signUp();
    const { id, sections } = await kanban(client);
    const { project, sections: stored } = await client.project(id);
    expect(project).toMatchObject({ view: 'board', doneSectionId: sections.done });
    expect(stored.map((s) => s.name).sort()).toEqual(['Backlog', 'Hotovo', 'Týden']);
  });

  it('still accepts the body of clients from before N15 (one sectionId)', async () => {
    const client = await ctx.signUp();
    const id = uuid();
    const res = await client.post('/api/projects', { id, sectionId: uuid(), name: 'Starý klient' });
    expect(res.statusCode).toBe(200);
    expect((await client.project(id)).project.view).toBe('list');
  });
});

describe('N14 view', () => {
  it('PATCH {view} is a preference without an operation, also in the archive', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('P');
    await client.post(`/api/projects/${id}/archive`);
    const res = await client.patch(`/api/projects/${id}`, { view: 'board' });
    expect(res.statusCode).toBe(200);
    expect(res.data.opId).toBeNull();
    expect((await client.project(id)).project.view).toBe('board');
    expect((await client.patch(`/api/projects/${id}`, { view: 'grid' })).statusCode).toBe(400);
  });
});

describe('N16 done section', () => {
  it('completion moves a card into the done section, undo returns it, reopen sends it back', async () => {
    const client = await ctx.signUp();
    const { id, sections } = await kanban(client);
    const task = await client.createTask(sections.week, 'Karta');
    const sub = await client.createTask(sections.week, 'Pod', { parentId: task });

    const done = await client.post(`/api/tasks/${task}/complete`);
    expect(done.data.opId).toEqual(expect.any(String));
    expect(await client.task(id, task)).toMatchObject({
      sectionId: sections.done,
      done: true,
      doneFromSectionId: sections.week,
    });
    expect((await client.task(id, sub)).sectionId).toBe(sections.done);

    await client.post(`/api/ops/${done.data.opId}/undo`);
    expect(await client.task(id, task)).toMatchObject({ sectionId: sections.week, done: false });

    await client.post(`/api/tasks/${task}/complete`);
    await client.post(`/api/tasks/${task}/reopen`);
    expect(await client.task(id, task)).toMatchObject({ sectionId: sections.week, done: false });
  });

  it('PUT done-section sets and clears it; deleting the section clears it too', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('P');
    const other = await client.createSection(id, 'Hotovo');
    const set = await client.put(`/api/projects/${id}/done-section`, { sectionId: other });
    expect(set.statusCode).toBe(200);
    expect(set.data.opId).toEqual(expect.any(String));
    expect((await client.project(id)).project.doneSectionId).toBe(other);

    const foreign = await (await ctx.signUp()).createProject('Cizí');
    const bad = await client.put(`/api/projects/${id}/done-section`, {
      sectionId: foreign.sectionId,
    });
    expect(bad.statusCode).toBe(404);

    await client.delete(`/api/sections/${other}`);
    expect((await client.project(id)).project.doneSectionId).toBeNull();
  });
});

describe('N16 archived sections', () => {
  it('hide from counts, move targets and views; stay read-only and searchable; restore', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Byt');
    const old = await client.createSection(id, 'Staré');
    await client.createTask(sectionId, 'Aktivní', { due: TODAY });
    const hidden = await client.createTask(old, 'Dlaždice v archivu', { due: TODAY });

    const archived = await client.post(`/api/sections/${old}/archive`);
    expect(archived.statusCode).toBe(200);
    expect(archived.data.opId).toEqual(expect.any(String));

    const [summary] = (await client.get(`/api/projects?include=sections&today=${TODAY}`)).data
      .projects;
    expect(summary.stats).toMatchObject({ open: 1, total: 1, sections: 1, dueToday: 1 });
    expect(summary.sections.map((s) => s.name)).toEqual(['Úkoly']);

    const today = await client.get(`/api/views/today?today=${TODAY}`);
    expect(today.data.tasks.map((t) => t.title)).toEqual(['Aktivní']);

    const found = await client.get('/api/search?q=dlazdice');
    expect(found.data.tasks.map((t) => [t.title, t.context.sectionArchived])).toEqual([
      ['Dlaždice v archivu', true],
    ]);

    const blocked = await client.post(`/api/tasks/${hidden}/complete`);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.data.code).toBe('SECTION_ARCHIVED');
    const intoArchived = await client.post('/api/tasks', {
      id: uuid(),
      sectionId: old,
      parentId: null,
      title: 'Nový',
    });
    expect(intoArchived.data.code).toBe('SECTION_ARCHIVED');
    const last = await client.post(`/api/sections/${sectionId}/archive`);
    expect(last.data.code).toBe('LAST_SECTION');

    expect((await client.post(`/api/sections/${old}/restore`)).statusCode).toBe(200);
    const restored = (await client.get(`/api/projects?today=${TODAY}`)).data.projects[0];
    expect(restored.stats).toMatchObject({ open: 2, sections: 2 });
  });
});
