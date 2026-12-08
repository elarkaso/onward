import { BACKUP_MEDIA_TYPE } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

/** F2: opakované úkoly přes API (příkazy, „Zpět“, potvrzení příkazu, pohledy, záloha a import). */
const ctx = useApp();
const weekly = { unit: 'week', interval: 1, weekdays: [5], from: 'due' };

/** Projekt s opakovaným úkolem „Zalít“ (pátek 4. 12., každý pátek) a hotovým pod-úkolem. */
async function plants() {
  const client = await ctx.signUp();
  const project = await client.createProject('Zahrada');
  const id = await client.createTask(project.sectionId, 'Zalít', {
    due: '2026-12-04',
    repeat: { unit: 'week' },
  });
  const childId = await client.createTask(project.sectionId, 'Hnojivo', { parentId: id });
  expect((await client.post(`/api/tasks/${childId}/complete`)).statusCode).toBe(200);
  return { client, project, id, childId };
}

const complete = (client, id, today, key = undefined) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/tasks/${id}/complete`,
    payload: { today },
    headers: { cookie: client.cookie, ...(key ? { 'idempotency-key': key } : {}) },
  });

describe('opakované úkoly (F2)', () => {
  it('dokončení posune termín podle dneška zařízení, otevře pod-úkoly; „Zpět“ vrátí obojí', async () => {
    const { client, project, id, childId } = await plants();
    expect(await client.task(project.id, id)).toMatchObject({ repeat: weekly });

    // Zpožděno o týden: zmeškaný pátek 11. 12. se přeskočí.
    const res = await complete(client, id, '2026-12-12');
    expect(res.statusCode).toBe(200);
    expect(await client.task(project.id, id)).toMatchObject({
      done: false,
      doneAt: null,
      due: '2026-12-18',
    });
    expect((await client.task(project.id, childId)).done).toBe(false);

    const { opId } = res.json();
    expect((await client.post(`/api/ops/${opId}/undo`)).statusCode).toBe(200);
    expect(await client.task(project.id, id)).toMatchObject({ due: '2026-12-04', done: false });
    expect((await client.task(project.id, childId)).done).toBe(true);
  });

  it('zopakované odeslání téže změny (offline fronta) termín neposune podruhé', async () => {
    const { client, project, id } = await plants();
    const key = `${Date.now()}:${uuid()}`;
    const first = await complete(client, id, '2026-12-04', key);
    const again = await complete(client, id, '2026-12-04', key);
    expect([first.statusCode, again.statusCode]).toEqual([200, 200]);
    expect(again.json().opId).toBe(first.json().opId);
    expect((await client.task(project.id, id)).due).toBe('2026-12-11');
  });

  it('pravidlo bez termínu je 400 VALIDATION; odebrání termínu opakování ukončí', async () => {
    const client = await ctx.signUp();
    const { id: projectId, sectionId } = await client.createProject('P');
    const id = await client.createTask(sectionId, 'Bez data');
    const res = await client.patch(`/api/tasks/${id}`, { repeat: { unit: 'day' } });
    expect(res.statusCode).toBe(400);
    expect(res.data.code).toBe('VALIDATION');

    await client.patch(`/api/tasks/${id}`, { due: '2026-12-04', repeat: { unit: 'day' } });
    await client.patch(`/api/tasks/${id}`, { due: null });
    expect(await client.task(projectId, id)).toMatchObject({ due: null, repeat: null });
  });

  it('pohledy Dnes a Nadcházející vracejí pravidlo; po dokončení je úkol jen u dalšího termínu', async () => {
    const { client, id } = await plants();
    const today = (await client.get('/api/views/today?today=2026-12-04')).data.tasks;
    expect(today.find((t) => t._id === id)).toMatchObject({ repeat: weekly });
    await complete(client, id, '2026-12-04');
    expect(
      (await client.get('/api/views/today?today=2026-12-04')).data.tasks.some((t) => t._id === id),
    ).toBe(false);
    const upcoming = (await client.get('/api/views/upcoming?today=2026-12-04&days=7')).data.tasks;
    expect(upcoming.find((t) => t._id === id)).toMatchObject({ due: '2026-12-11', done: false });
  });

  it('záloha JSONL, JSON i CSV přenese pravidlo do jiného účtu', async () => {
    const { client, project } = await plants();
    const target = await ctx.signUp();
    const repeated = async (owner) =>
      ctx.mongo.db
        .collection('tasks')
        .find({ ownerId: owner, title: 'Zalít' })
        .toArray()
        .then((docs) => docs.map((doc) => ({ due: doc.due, repeat: doc.repeat })));
    const ownerOf = async (c) => (await c.get('/api/auth/me')).data.user.id;

    const jsonl = await client.get('/api/export?format=jsonl');
    const restored = await ctx.app.inject({
      method: 'POST',
      url: '/api/import/backup',
      payload: jsonl.body,
      headers: { cookie: target.cookie, 'content-type': BACKUP_MEDIA_TYPE },
    });
    expect(restored.statusCode, restored.body).toBe(200);

    const json = await client.get('/api/export');
    expect((await target.post('/api/import', { format: 'json', data: json.data })).statusCode).toBe(
      200,
    );

    const csv = await client.get(`/api/projects/${project.id}/export.csv`);
    expect(csv.body.split('\r\n')[0]).toContain('REPEAT');
    const fromCsv = await target.post('/api/import', {
      format: 'csv',
      name: 'Zahrada',
      content: csv.body,
      today: '2026-12-04',
    });
    expect(fromCsv.statusCode).toBe(200);
    expect(fromCsv.data.warnings).toEqual([]);

    expect(await repeated(await ownerOf(target))).toEqual([
      { due: '2026-12-04', repeat: weekly },
      { due: '2026-12-04', repeat: weekly },
      { due: '2026-12-04', repeat: weekly },
    ]);
  });

  it('CSV z Todoistu: pravidlo v DATE dostane termín prvního výskytu od dneška uživatele', async () => {
    const client = await ctx.signUp();
    const res = await client.post('/api/import', {
      format: 'csv',
      name: 'Todoist',
      content: 'TYPE,CONTENT,DATE\ntask,Vynést koš,every monday',
      today: '2026-12-04',
    });
    expect(res.statusCode).toBe(200);
    const task = await ctx.mongo.db
      .collection('tasks')
      .findOne({ projectId: res.data.projectIds[0], title: 'Vynést koš' });
    expect(task).toMatchObject({
      due: '2026-12-07',
      repeat: { unit: 'week', interval: 1, weekdays: [1], from: 'due' },
    });
  });

  it('záloha JSONL s pravidlem bez termínu se odmítne celá', async () => {
    const { client } = await plants();
    const jsonl = (await client.get('/api/export?format=jsonl')).body.replace(
      '"due":"2026-12-04"',
      '"due":null',
    );
    const target = await ctx.signUp();
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/import/backup',
      payload: jsonl,
      headers: { cookie: target.cookie, 'content-type': BACKUP_MEDIA_TYPE },
    });
    expect(res.statusCode).toBe(400);
    expect((await target.get('/api/projects')).data.projects).toEqual([]);
  });
});
