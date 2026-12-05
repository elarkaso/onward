import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();

describe('projects and sections over HTTP', () => {
  it('creates a project with its default section, bumps rev and records an operation', async () => {
    const client = await ctx.signUp();
    const { id, sectionId, res } = await client.createProject('Rekonstrukce');
    expect(res.data.opId).toEqual(expect.any(String));
    expect(res.data.rev).toEqual({ [id]: 1 });
    expect(res.data.changes.sections.upsert[0]).toMatchObject({ _id: sectionId, name: 'Úkoly' });
    expect(res.data.changes.projects.upsert[0]).not.toHaveProperty('ownerId');

    const project = await client.project(id);
    expect(project.project).toMatchObject({ name: 'Rekonstrukce', status: 'active', rev: 1 });
    expect(project.sections).toHaveLength(1);
    expect(project.project.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('names the default section in the language the client sends (N8)', async () => {
    const client = await ctx.signUp();
    const res = await client.post('/api/projects', {
      id: uuid(),
      sectionId: uuid(),
      name: 'Trip',
      sectionName: 'Tasks',
    });
    expect(res.data.changes.sections.upsert[0]).toMatchObject({ name: 'Tasks' });
  });

  it('is idempotent: repeating a create with the same id returns the existing document without an operation', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject();
    const body = { id: uuid(), sectionId, parentId: null, title: 'Jednou' };
    const first = await client.post('/api/tasks', body);
    const again = await client.post('/api/tasks', body);
    expect(again.statusCode).toBe(200);
    expect(again.data.opId).toBeNull();
    expect(again.data.changes.tasks.upsert[0].rank).toBe(first.data.changes.tasks.upsert[0].rank);
  });

  it('returns 400 VALIDATION as problem+json with zod issues', async () => {
    const client = await ctx.signUp();
    const res = await client.post('/api/projects', {
      id: 'not-a-uuid',
      sectionId: uuid(),
      name: '',
    });
    expect(res.statusCode).toBe(400);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.data).toMatchObject({ status: 400, code: 'VALIDATION' });
    expect(res.data.issues.map((i) => i.path[0]).sort()).toEqual(['id', 'name']);
  });

  it('rejects malformed JSON with 400', async () => {
    const client = await ctx.signUp();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: client.cookie, 'content-type': 'application/json' },
      payload: '{nope',
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects prototype poisoning and bodies that are not objects with 400 VALIDATION (TS2)', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject();
    const send = (method, url, payload) =>
      ctx.app.inject({
        method,
        url,
        headers: { cookie: client.cookie, 'content-type': 'application/json' },
        payload,
      });

    const fields = `"id":"${uuid()}","sectionId":"${uuid()}","name":"P"`;
    for (const payload of [
      `{${fields},"__proto__":{"ownerId":"someone-else"}}`,
      `{${fields},"constructor":{"prototype":{"ownerId":"someone-else"}}}`,
    ]) {
      const res = await send('POST', '/api/projects', payload);
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe('VALIDATION');
    }

    // Dřív `'collapsed' in "x"` → TypeError → 500 INTERNAL.
    for (const payload of ['"x"', '[]', '1', 'null']) {
      const res = await send('PATCH', `/api/sections/${sectionId}`, payload);
      expect(res.statusCode, payload).toBe(400);
      expect(JSON.parse(res.body).code).toBe('VALIDATION');
    }
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '["a@b.cz"]',
    });
    expect(login.statusCode).toBe(400);

    // Platný objekt i prázdné tělo s Content-Type (= prázdný objekt) projdou dál.
    const rename = await send('PATCH', `/api/sections/${sectionId}`, '{"name":"Jinak"}');
    expect(rename.statusCode).toBe(200);
    const taskId = await client.createTask(sectionId, 'Úkol');
    expect((await send('POST', `/api/tasks/${taskId}/complete`, '')).statusCode).toBe(200);
  });

  it('renames, moves, collapses and deletes sections; the last section cannot be deleted (I1)', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    const backlog = await client.createSection(id, 'Backlog');

    expect((await client.patch(`/api/sections/${backlog}`, { name: 'Později' })).statusCode).toBe(
      200,
    );
    const collapse = await client.patch(`/api/sections/${backlog}`, { collapsed: true });
    expect(collapse.data.opId).toBeNull();
    await client.post(`/api/sections/${backlog}/move`, { afterId: null });

    const project = await client.project(id);
    const sorted = [...project.sections].sort((a, b) => (a.rank < b.rank ? -1 : 1));
    expect(sorted.map((s) => [s.name, s.collapsed])).toEqual([
      ['Později', true],
      ['Úkoly', false],
    ]);

    expect((await client.delete(`/api/sections/${backlog}`)).statusCode).toBe(200);
    const last = await client.delete(`/api/sections/${sectionId}`);
    expect(last.statusCode).toBe(409);
    expect(last.data.code).toBe('LAST_SECTION');
  });

  it('archive makes the project read-only (I5) and moves it to the archive list', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Starý');
    const taskId = await client.createTask(sectionId, 'Úkol');
    await client.post(`/api/projects/${id}/archive`);

    const blocked = [
      await client.post(`/api/tasks/${taskId}/complete`),
      await client.post('/api/tasks', { id: uuid(), sectionId, parentId: null, title: 'X' }),
      await client.patch(`/api/projects/${id}`, { name: 'Nový' }),
      await client.post(`/api/projects/${id}/sections`, { id: uuid(), name: 'X' }),
    ];
    for (const res of blocked) expect(res.data.code).toBe('PROJECT_ARCHIVED');

    const active = await client.get('/api/projects?status=active');
    const archived = await client.get('/api/projects?status=archived');
    expect(active.data.projects.map((p) => p._id)).not.toContain(id);
    expect(archived.data.projects.map((p) => p._id)).toContain(id);

    await client.post(`/api/projects/${id}/restore`);
    expect((await client.post(`/api/tasks/${taskId}/complete`)).statusCode).toBe(200);
  });

  it('delete removes the project with sections and tasks', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    await client.createTask(sectionId, 'A');
    expect((await client.delete(`/api/projects/${id}`)).statusCode).toBe(200);
    expect((await client.get(`/api/projects/${id}`)).statusCode).toBe(404);
    expect(await ctx.mongo.db.collection('tasks').countDocuments({ projectId: id })).toBe(0);
  });

  it('orders projects by rank and moves them', async () => {
    const client = await ctx.signUp();
    const a = (await client.createProject('A')).id;
    await client.createProject('B');
    await client.post(`/api/projects/${a}/move`, {});
    const list = await client.get('/api/projects');
    expect(list.data.projects.map((p) => p.name)).toEqual(['B', 'A']);
  });
});

describe('tasks over HTTP', () => {
  it('complete cascades down, reopen cascades up (I4)', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    const parent = await client.createTask(sectionId, 'Rodič');
    const child = await client.createTask(sectionId, 'Dítě', { parentId: parent });

    const done = await client.post(`/api/tasks/${parent}/complete`);
    expect(done.data.changes.tasks.upsert.map((t) => t.done)).toEqual([true, true]);
    expect((await client.task(id, child)).doneAt).toEqual(expect.any(String));

    await client.post(`/api/tasks/${child}/reopen`);
    expect((await client.task(id, parent)).done).toBe(false);
  });

  it('updates only the sent fields', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    const task = await client.createTask(sectionId, 'A', { note: 'pozn', priority: 'high' });
    await client.patch(`/api/tasks/${task}`, { due: '2026-12-24' });
    expect(await client.task(id, task)).toMatchObject({
      due: '2026-12-24',
      note: 'pozn',
      priority: 'high',
    });
  });

  it('moves a subtree to another project and bumps both revisions', async () => {
    const client = await ctx.signUp();
    const source = await client.createProject('Zdroj');
    const target = await client.createProject('Cíl');
    const task = await client.createTask(source.sectionId, 'A');
    const child = await client.createTask(source.sectionId, 'A1', { parentId: task });

    const res = await client.post(`/api/tasks/${task}/move`, {
      sectionId: target.sectionId,
      parentId: null,
    });
    expect(Object.keys(res.data.rev).sort()).toEqual([source.id, target.id].sort());
    const moved = await client.project(target.id);
    expect(moved.tasks.map((t) => t._id).sort()).toEqual([task, child].sort());
    expect((await client.project(source.id)).tasks).toHaveLength(0);
  });

  it('refuses to move a task into its own subtree (I3)', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject();
    const task = await client.createTask(sectionId, 'A');
    const child = await client.createTask(sectionId, 'A1', { parentId: task });
    const res = await client.post(`/api/tasks/${task}/move`, { sectionId, parentId: child });
    expect(res.statusCode).toBe(409);
    expect(res.data.code).toBe('MOVE_INTO_SELF');
  });

  it('delete removes the subtree', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject();
    const task = await client.createTask(sectionId, 'A');
    await client.createTask(sectionId, 'A1', { parentId: task });
    await client.createTask(sectionId, 'B');
    await client.delete(`/api/tasks/${task}`);
    expect((await client.project(id)).tasks.map((t) => t.title)).toEqual(['B']);
  });

  it('returns 404 for unknown ids', async () => {
    const client = await ctx.signUp();
    expect((await client.post(`/api/tasks/${uuid()}/complete`)).statusCode).toBe(404);
    expect((await client.get(`/api/projects/${uuid()}`)).statusCode).toBe(404);
    expect((await client.get('/api/nothing')).data.code).toBe('NOT_FOUND');
  });
});

describe('project summaries (S1, S4, D3)', () => {
  it('counts top-level tasks, subtasks, sections, nearest due date, today and overdue', async () => {
    const client = await ctx.signUp();
    const { id, sectionId } = await client.createProject('Byt');
    await client.createSection(id, 'Backlog');
    const a = await client.createTask(sectionId, 'A', { due: '2026-12-01' });
    await client.createTask(sectionId, 'A1', { parentId: a, due: '2026-12-04' });
    await client.createTask(sectionId, 'B', { due: '2026-11-01' });
    const c = await client.createTask(sectionId, 'C');
    await client.post(`/api/tasks/${c}/complete`);
    // Hotový úkol po termínu se nepočítá.
    const d = await client.createTask(sectionId, 'D', { due: '2026-10-01' });
    await client.post(`/api/tasks/${d}/complete`);

    const res = await client.get('/api/projects?status=active&today=2026-12-04&include=sections');
    const [card] = res.data.projects;
    expect(card.stats).toEqual({
      open: 2,
      done: 2,
      total: 4,
      sections: 2,
      allTasks: 5,
      subtasks: 1,
      nearestDue: '2026-11-01',
      dueToday: 1,
      overdue: 2,
    });
    expect(card.sections.map((s) => s.name)).toEqual(['Úkoly', 'Backlog']);
  });

  it('returns zero stats for an empty project and omits sections unless asked', async () => {
    const client = await ctx.signUp();
    await client.createProject('Prázdný');
    const [card] = (await client.get('/api/projects')).data.projects;
    expect(card.stats).toMatchObject({ open: 0, total: 0, sections: 1, nearestDue: null });
    expect(card).not.toHaveProperty('sections');
  });
});
