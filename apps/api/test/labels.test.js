import { BACKUP_MEDIA_TYPE, LABEL_LIMITS } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { DEFAULT_QUOTAS } from '../src/db/usage.js';
import { useApp, uuid } from './helpers.js';

/** F3: štítky přes API (příkazy, pohled, seznam, filtry hledání, kvóta, přenos). */
const ctx = useApp({ quotas: { ...DEFAULT_QUOTAS, labels: 4 } });
const TODAY = '2026-12-04';

const titles = (res) => res.data.tasks.map((task) => task.title);
const ownerOf = async (client) => (await client.get('/api/auth/me')).data.user.id;
/** Štítky úkolů vlastníka podle názvu (přímo z databáze, i z archivu). */
const labelsOf = async (ownerId, titles) =>
  Object.fromEntries(
    (
      await ctx.mongo.db
        .collection('tasks')
        .find({ ownerId, title: { $in: titles } })
        .toArray()
    ).map((task) => [task.title, task.labels ?? []]),
  );

/**
 * Byt: Dlažba (práce, doma), Elektrikář (práce, hotový), Malování (doma);
 * Chata: Komín (práce), oddíl Staré (archivovaný): Plot (práce); Archiv (archivovaný): Půda (práce).
 */
async function seed() {
  const client = await ctx.signUp();
  const byt = await client.createProject('Byt');
  const chata = await client.createProject('Chata');
  const archiv = await client.createProject('Archiv');
  const ids = {
    dlazba: await client.createTask(byt.sectionId, 'Dlažba', { labels: ['Práce', '@doma'] }),
    elektrikar: await client.createTask(byt.sectionId, 'Elektrikář', { labels: ['práce'] }),
    malovani: await client.createTask(byt.sectionId, 'Malování', { labels: ['doma'] }),
    komin: await client.createTask(chata.sectionId, 'Komín', { labels: ['práce'] }),
  };
  await client.post(`/api/tasks/${ids.elektrikar}/complete`);
  const stare = await client.createSection(chata.id, 'Staré');
  ids.plot = await client.createTask(stare, 'Plot', { labels: ['práce'] });
  await client.post(`/api/sections/${stare}/archive`);
  ids.puda = await client.createTask(archiv.sectionId, 'Půda', { labels: ['práce'] });
  await client.post(`/api/projects/${archiv.id}/archive`);
  return { client, byt, chata, archiv, ids };
}

describe('štítky (F3)', () => {
  it('úkol uloží štítky normalizované; seznam štítků má počty otevřených a všech', async () => {
    const { client, byt, ids } = await seed();
    expect((await client.task(byt.id, ids.dlazba)).labels).toEqual(['doma', 'práce']);
    const res = await client.get('/api/labels');
    expect(res.statusCode).toBe(200);
    expect(res.data.labels).toEqual([
      { name: 'doma', open: 2, total: 2 },
      { name: 'práce', open: 2, total: 5 },
    ]);
    const update = await client.patch(`/api/tasks/${ids.dlazba}`, { labels: [] });
    expect(update.statusCode).toBe(200);
    expect(await client.task(byt.id, ids.dlazba)).not.toHaveProperty('labels');
    expect(
      (await client.patch(`/api/tasks/${ids.dlazba}`, { labels: ['dvě slova'] })).statusCode,
    ).toBe(400);
  });

  it('pohled štítku: otevřené úkoly z aktivních projektů a oddílů, jen vlastníka', async () => {
    const { client } = await seed();
    const res = await client.get(`/api/views/label?name=${encodeURIComponent('PRÁCE')}`);
    expect(res.statusCode).toBe(200);
    expect(res.data).toMatchObject({ label: 'práce', truncated: false });
    expect(titles(res)).toEqual(['Dlažba', 'Komín']);
    expect(res.data.tasks[0].context).toMatchObject({ projectName: 'Byt', sectionName: 'Úkoly' });
    expect((await client.get('/api/views/label?name=a%20b')).statusCode).toBe(400);

    const other = await ctx.signUp();
    expect(titles(await other.get('/api/views/label?name=práce'))).toEqual([]);
    expect((await other.get('/api/labels')).data.labels).toEqual([]);
  });

  it('přejmenování a smazání mění úkoly všech projektů (i v archivu) jednou operací se „Zpět“', async () => {
    const { client } = await seed();
    const owner = await ownerOf(client);
    const all = ['Dlažba', 'Elektrikář', 'Malování', 'Komín', 'Plot', 'Půda'];
    const original = await labelsOf(owner, all);

    // Cizí účet štítek nevidí: přejmenování u něj nic nezmění.
    const other = await ctx.signUp();
    expect((await other.patch('/api/labels/práce', { newName: 'cizí' })).data.changes).toEqual({});

    const renamed = await client.patch(`/api/labels/${encodeURIComponent('práce')}`, {
      newName: 'Doma',
    });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(await labelsOf(owner, all)).toEqual({
      Dlažba: ['doma'],
      Elektrikář: ['doma'],
      Malování: ['doma'],
      Komín: ['doma'],
      Plot: ['doma'],
      Půda: ['doma'],
    });
    expect(Object.keys(renamed.data.rev)).toHaveLength(3);
    expect((await client.post(`/api/ops/${renamed.data.opId}/undo`)).statusCode).toBe(200);
    expect(await labelsOf(owner, all)).toEqual(original);

    const deleted = await client.delete('/api/labels/doma');
    expect(deleted.statusCode).toBe(200);
    expect(await labelsOf(owner, ['Dlažba', 'Malování'])).toEqual({
      Dlažba: ['práce'],
      Malování: [],
    });
    expect((await client.patch('/api/labels/doma', { newName: 'doma' })).statusCode).toBe(400);
  });

  it(`přejmenování nad ${LABEL_LIMITS.renameTasks} úkolů odmítne dřív, než je načte`, async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Hodně');
    const tasks = ctx.mongo.db.collection('tasks');
    const template = await tasks.findOne({
      _id: await client.createTask(sectionId, 'Vzor', { labels: ['velký'] }),
    });
    await tasks.insertMany(
      Array.from({ length: LABEL_LIMITS.renameTasks }, () => ({ ...template, _id: uuid() })),
    );
    const res = await client.delete('/api/labels/velký');
    expect(res.statusCode).toBe(403);
    expect(res.data.issues[0]).toMatchObject({
      quota: 'labelTasks',
      limit: LABEL_LIMITS.renameTasks,
    });
  });

  it('kvóta různých štítků účtu platí pro nový štítek, ne pro už použitý', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Kvóta');
    const id = await client.createTask(sectionId, 'A', { labels: ['a', 'b', 'c', 'd'] });
    const over = await client.createTask(sectionId, 'B', { labels: ['a'] });
    const res = await client.patch(`/api/tasks/${over}`, { labels: ['a', 'e'] });
    expect(res.statusCode).toBe(403);
    expect(res.data.issues[0]).toMatchObject({ quota: 'labels', limit: 4 });
    // Přejmenování na nový název počet nezvýší.
    expect((await client.patch('/api/labels/d', { newName: 'e' })).statusCode).toBe(200);
    expect((await client.patch(`/api/tasks/${id}`, { labels: ['a', 'b'] })).statusCode).toBe(200);
    const plan = await client.get('/api/auth/plan');
    expect(plan.data).toMatchObject({ quotas: { labels: 4 }, usage: { labels: 2 } });
  });
});

describe('filtry hledání (F3)', () => {
  it('štítek, priorita a termín; s filtrem jde hledat i bez slov', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Filtry');
    await client.createTask(sectionId, 'Po termínu', { due: '2026-12-01', labels: ['x'] });
    await client.createTask(sectionId, 'Dnes', { due: TODAY, priority: 'high' });
    await client.createTask(sectionId, 'Za týden', { due: '2026-12-10', labels: ['x'] });
    await client.createTask(sectionId, 'Za osm dní', { due: '2026-12-11' });
    await client.createTask(sectionId, 'Bez termínu', { priority: 'high', labels: ['x'] });
    const search = async (params) =>
      titles(await client.get(`/api/search?today=${TODAY}&${params}`)).sort();

    expect(await search('label=X')).toEqual(['Bez termínu', 'Po termínu', 'Za týden']);
    expect(await search('priority=high')).toEqual(['Bez termínu', 'Dnes']);
    expect(await search('due=overdue')).toEqual(['Po termínu']);
    expect(await search('due=today')).toEqual(['Dnes']);
    expect(await search('due=week')).toEqual(['Dnes', 'Za týden']);
    expect(await search('due=none')).toEqual(['Bez termínu']);
    expect(await search('label=x&priority=high')).toEqual(['Bez termínu']);
    expect(await search('q=term&label=x')).toEqual(['Bez termínu', 'Po termínu']);
    expect(await search('q=&label=&priority=&due=')).toEqual([]);
    expect((await client.get('/api/search?due=later')).statusCode).toBe(400);
  });

  it('filtr platí v databázi před výběrem nejlepších výsledků i nad 500 shodami', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Sklad');
    const tasks = ctx.mongo.db.collection('tasks');
    const template = await tasks.findOne({ _id: await client.createTask(sectionId, 'Krabice') });
    // 600 silnějších shod (v názvu) bez štítku a 520 slabších (jen v poznámce) se štítkem.
    await tasks.insertMany([
      ...Array.from({ length: 600 }, (_, i) => ({
        ...template,
        _id: uuid(),
        title: `Krabice ${i}`,
        rank: `b${String(i).padStart(4, '0')}`,
      })),
      ...Array.from({ length: 520 }, (_, i) => ({
        ...template,
        _id: uuid(),
        title: `Položka ${i}`,
        note: 'do krabice',
        labels: ['sklad'],
        rank: `c${String(i).padStart(4, '0')}`,
      })),
    ]);
    const res = await client.get('/api/search?q=krabic&label=sklad');
    expect(res.statusCode).toBe(200);
    expect(res.data.total).toBe(520);
    expect(titles(res)).toEqual(Array.from({ length: 50 }, (_, i) => `Položka ${i}`));
    expect((await client.get('/api/search?q=krabic')).data.total).toBe(1121);
    const view = await client.get('/api/views/label?name=sklad');
    expect(view.data.tasks).toHaveLength(500);
    expect(view.data.truncated).toBe(true);
  });
});

describe('přenos štítků (F3)', () => {
  it('záloha JSONL, JSON i CSV přenese štítky do jiného účtu', async () => {
    const { client, byt } = await seed();
    const target = await ctx.signUp();
    const imported = async (owner) =>
      (
        await ctx.mongo.db.collection('tasks').find({ ownerId: owner, title: 'Dlažba' }).toArray()
      ).map((task) => task.labels);

    const jsonl = await client.get('/api/export?format=jsonl');
    const restored = await ctx.app.inject({
      method: 'POST',
      url: '/api/import/backup',
      payload: jsonl.body,
      headers: { cookie: target.cookie, 'content-type': BACKUP_MEDIA_TYPE },
    });
    expect(restored.statusCode, restored.body).toBe(200);
    const json = await client.get('/api/export');
    const fromJson = await target.post('/api/import', { format: 'json', data: json.data });
    expect(fromJson.statusCode).toBe(200);
    const csv = await client.get(`/api/projects/${byt.id}/export.csv`);
    expect(csv.body).toContain('Dlažba @doma @práce');
    const fromCsv = await target.post('/api/import', {
      format: 'csv',
      name: 'Byt',
      content: csv.body,
    });
    expect(fromCsv.statusCode).toBe(200);
    expect(fromCsv.data.warnings).toEqual([]);

    expect(await imported(await ownerOf(target))).toEqual([
      ['doma', 'práce'],
      ['doma', 'práce'],
      ['doma', 'práce'],
    ]);
  });

  it('záloha JSONL nad kvótou štítků se odmítne celá', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Plný');
    await client.createTask(sectionId, 'A', { labels: ['a', 'b', 'c'] });
    const source = await ctx.signUp();
    const other = await source.createProject('Jiný');
    await source.createTask(other.sectionId, 'B', { labels: ['x', 'y'] });
    const jsonl = await source.get('/api/export?format=jsonl');
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/import/backup',
      payload: jsonl.body,
      headers: { cookie: client.cookie, 'content-type': BACKUP_MEDIA_TYPE },
    });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).issues[0]).toMatchObject({ quota: 'labels' });
    expect((await client.get('/api/projects')).data.projects).toHaveLength(1);
  });
});
