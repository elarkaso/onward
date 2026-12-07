import { describe, expect, it } from 'vitest';
import { measureUsage } from '../src/db/usage.js';
import { useApp, uuid } from './helpers.js';

/** TS6: kvóty na objem dat účtu. Malé hodnoty, aby se daly v testu překročit. */
const quotas = { projects: 2, sections: 6, tasks: 5, tasksPerProject: 3, noteBytes: 10 };
const ctx = useApp({ quotas });

const usageOf = async (client) => {
  const { user } = (await client.get('/api/auth/me')).data;
  return (await ctx.mongo.db.collection('users').findOne({ _id: user.id })).usage;
};

const expectQuota = (res, quota) => {
  expect(res.statusCode).toBe(403);
  expect(res.data.code).toBe('QUOTA_EXCEEDED');
  expect(res.data.issues[0]).toMatchObject({ quota, limit: quotas[quota] });
};

describe('kvóty (TS6)', () => {
  it('počet projektů: nad kvótu nic nevznikne, po smazání jde založit znovu', async () => {
    const client = await ctx.signUp();
    const { id } = await client.createProject('A');
    await client.createProject('B');
    const third = await client.post('/api/projects', {
      id: uuid(),
      name: 'C',
      sections: [{ id: uuid(), name: 'Úkoly' }],
    });
    expectQuota(third, 'projects');
    expect((await client.get('/api/projects')).data.projects).toHaveLength(2);

    expect((await client.delete(`/api/projects/${id}`)).statusCode).toBe(200);
    expect((await client.createProject('C')).res.statusCode).toBe(200);
    expect(await usageOf(client)).toMatchObject({ projects: 2, sections: 2, tasks: 0 });
  });

  it('úkoly v projektu: nový úkol ani přesun z jiného projektu limit nepřekročí', async () => {
    const client = await ctx.signUp();
    const full = await client.createProject('Plný');
    const other = await client.createProject('Druhý');
    for (const title of ['1', '2', '3']) await client.createTask(full.sectionId, title);
    const fourth = await client.post('/api/tasks', {
      id: uuid(),
      sectionId: full.sectionId,
      title: '4',
    });
    expectQuota(fourth, 'tasksPerProject');
    expect(fourth.data.issues[0].projectId).toBe(full.id);

    const elsewhere = await client.createTask(other.sectionId, 'jinde');
    const move = await client.post(`/api/tasks/${elsewhere}/move`, { sectionId: full.sectionId });
    expectQuota(move, 'tasksPerProject');
    expect((await client.task(other.id, elsewhere)).sectionId).toBe(other.sectionId);
    // přesun uvnitř plného projektu kvótu nemění
    const inside = await client.createSection(full.id, 'Další');
    const [first] = (await client.project(full.id)).tasks;
    expect(
      (await client.post(`/api/tasks/${first._id}/move`, { sectionId: inside })).statusCode,
    ).toBe(200);
  });

  it('úkoly celkem a poznámky; smazat jde i nad kvótou, „Zpět“ počty vrátí', async () => {
    const client = await ctx.signUp();
    const a = await client.createProject('A');
    const b = await client.createProject('B');
    const ids = [];
    for (const title of ['1', '2', '3']) ids.push(await client.createTask(a.sectionId, title));
    ids.push(await client.createTask(b.sectionId, '4'), await client.createTask(b.sectionId, '5'));
    const sixth = await client.post('/api/tasks', {
      id: uuid(),
      sectionId: b.sectionId,
      title: '6',
    });
    expectQuota(sixth, 'tasks');

    // poznámka: 10 bajtů projde, 11 ne (ř = 2 bajty UTF-8)
    expect((await client.patch(`/api/tasks/${ids[0]}`, { note: 'řřřřř' })).statusCode).toBe(200);
    expectQuota(await client.patch(`/api/tasks/${ids[1]}`, { note: 'x' }), 'noteBytes');
    // zkrácení poznámky vždy projde
    expect((await client.patch(`/api/tasks/${ids[0]}`, { note: 'ř' })).statusCode).toBe(200);
    expect(await usageOf(client)).toMatchObject({ tasks: 5, noteBytes: 2 });

    const deleted = await client.delete(`/api/tasks/${ids[0]}`);
    expect(deleted.statusCode).toBe(200);
    expect(await usageOf(client)).toMatchObject({ tasks: 4, noteBytes: 0 });
    expect((await client.post(`/api/ops/${deleted.data.opId}/undo`)).statusCode).toBe(200);
    expect(await usageOf(client)).toMatchObject({ tasks: 5, noteBytes: 2 });

    // počítadla sedí s daty
    const { user } = (await client.get('/api/auth/me')).data;
    expect(await usageOf(client)).toEqual(await measureUsage(ctx.mongo.db, user.id));
  });

  it('import nad kvótu se odmítne celý, obnovení z koše taky', async () => {
    const client = await ctx.signUp();
    const project = await client.createProject('Zdroj');
    for (const title of ['1', '2']) await client.createTask(project.sectionId, title);
    const backup = (await client.get('/api/export')).data;
    // druhá kopie projektu by překročila kvótu projektů i úkolů
    await client.createProject('Druhý');
    const imported = await client.post('/api/import', { format: 'json', data: backup });
    expectQuota(imported, 'projects');
    expect((await client.get('/api/projects')).data.projects).toHaveLength(2);

    const removed = await client.delete(`/api/projects/${project.id}`);
    await client.createProject('Náhrada');
    const restored = await client.post(`/api/trash/${removed.data.opId}/restore`);
    expectQuota(restored, 'projects');
    expect((await client.get('/api/trash')).data.items).toHaveLength(1);
  });

  it('účet bez počítadel (z doby před TS6) se při první změně změří', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Starý');
    await client.patch(`/api/tasks/${await client.createTask(sectionId, 'x')}`, { note: 'abc' });
    const { user } = (await client.get('/api/auth/me')).data;
    await ctx.mongo.db.collection('users').updateOne({ _id: user.id }, { $unset: { usage: 1 } });

    await client.createTask(sectionId, 'y');
    expect(await usageOf(client)).toMatchObject({
      projects: 1,
      sections: 1,
      tasks: 2,
      noteBytes: 3,
    });
  });
});
