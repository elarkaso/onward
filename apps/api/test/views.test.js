import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();
const TODAY = '2026-12-04';

const titles = (res) => res.data.tasks.map((t) => t.title);

describe('views „Dnes“ and „Nadcházející“ (N4)', () => {
  /** Úkoly s různými termíny ve dvou projektech, jeden projekt archivovaný. */
  async function seed() {
    const client = await ctx.signUp();
    const a = await client.createProject('Byt');
    const b = await client.createProject('Cesta');
    const archived = await client.createProject('Starý');
    const parent = await client.createTask(a.sectionId, 'Koupelna');
    await client.createTask(a.sectionId, 'Dlažba', { parentId: parent, due: TODAY });
    await client.createTask(a.sectionId, 'Elektrikář', { due: '2026-12-01' });
    const done = await client.createTask(a.sectionId, 'Hotový', { due: '2026-12-02' });
    await client.post(`/api/tasks/${done}/complete`);
    await client.createTask(b.sectionId, 'Letenky', { due: '2026-12-05' });
    await client.createTask(b.sectionId, 'Vízum', { due: '2026-12-18' });
    await client.createTask(b.sectionId, 'Hotel', { due: '2026-12-19' });
    await client.createTask(b.sectionId, 'Bez termínu');
    await client.createTask(archived.sectionId, 'V archivu', { due: '2026-12-01' });
    await client.post(`/api/projects/${archived.id}/archive`);
    return { client, a };
  }

  it('Dnes = open tasks due today or overdue, any depth, only active projects, oldest first', async () => {
    const { client } = await seed();
    const res = await client.get(`/api/views/today?today=${TODAY}`);
    expect(res.statusCode).toBe(200);
    expect(titles(res)).toEqual(['Elektrikář', 'Dlažba']);
    expect(res.data.truncated).toBe(false);
  });

  it('each task carries its place (project › section › parents) and n/m progress', async () => {
    const { client } = await seed();
    const res = await client.get(`/api/views/today?today=${TODAY}`);
    const dlazba = res.data.tasks.find((t) => t.title === 'Dlažba');
    expect(dlazba.context).toMatchObject({
      projectName: 'Byt',
      projectStatus: 'active',
      sectionName: 'Úkoly',
      parents: ['Koupelna'],
    });
    expect(dlazba).not.toHaveProperty('note');
    expect(dlazba.hasNote).toBe(false);
  });

  it('Nadcházející = from tomorrow up to `days` ahead (default 14)', async () => {
    const { client } = await seed();
    const res = await client.get(`/api/views/upcoming?today=${TODAY}`);
    expect(res.data).toMatchObject({ today: TODAY, until: '2026-12-18' });
    expect(titles(res)).toEqual(['Letenky', 'Vízum']);
    const longer = await client.get(`/api/views/upcoming?today=${TODAY}&days=30`);
    expect(titles(longer)).toEqual(['Letenky', 'Vízum', 'Hotel']);
    expect((await client.get('/api/views/upcoming?days=999')).statusCode).toBe(400);
  });

  it('shows only the signed-in user’s tasks', async () => {
    await seed();
    const other = await ctx.signUp();
    const res = await other.get(`/api/views/today?today=${TODAY}`);
    expect(res.data.tasks).toEqual([]);
  });
});

describe('search (N5)', () => {
  async function seed() {
    const client = await ctx.signUp();
    const p = await client.createProject('Rekonstrukce');
    const old = await client.createProject('Archiv');
    await client.createTask(p.sectionId, 'Objednat dlažbu do koupelny');
    await client.createTask(p.sectionId, 'Zavolat obkladači', {
      note: `${'Text. '.repeat(30)}Domluvit pokládku DLAŽBY v koupelně.${' Konec.'.repeat(30)}`,
    });
    const done = await client.createTask(p.sectionId, 'Koupit dlaždice');
    await client.post(`/api/tasks/${done}/complete`);
    await client.createTask(old.sectionId, 'Stará dlažba');
    await client.post(`/api/projects/${old.id}/archive`);
    await client.createTask(p.sectionId, 'Naučit se C++ (kurz)');
    return client;
  }

  it('ignores case and diacritics and ranks title > note, open > done, active > archive', async () => {
    const client = await seed();
    const res = await client.get('/api/search?q=DLAZ');
    expect(res.statusCode).toBe(200);
    expect(res.data.terms).toEqual(['dlaz']);
    expect(titles(res)).toEqual([
      'Objednat dlažbu do koupelny',
      'Stará dlažba',
      'Koupit dlaždice',
      'Zavolat obkladači',
    ]);
    expect(res.data.total).toBe(4);
    expect(res.data.tasks[1].context.projectStatus).toBe('archived');
  });

  it('every word must match, in the title or in the note', async () => {
    const client = await seed();
    expect(titles(await client.get('/api/search?q=dlaz%20koupel'))).toEqual([
      'Objednat dlažbu do koupelny',
      'Zavolat obkladači',
    ]);
    expect(titles(await client.get('/api/search?q=dlaz%20tokio'))).toEqual([]);
    // řídicí znak (NUL) je oddělovač, ne chyba serveru
    expect(titles(await client.get('/api/search?q=dlaz%00koupel'))).toEqual([
      'Objednat dlažbu do koupelny',
      'Zavolat obkladači',
    ]);
  });

  it('returns a note snippet around the match instead of the whole note', async () => {
    const client = await seed();
    const [hit] = (await client.get('/api/search?q=pokladku')).data.tasks;
    expect(hit.noteSnippet).toMatch(/^….*pokládku DLAŽBY.*…$/);
    expect(hit.noteSnippet.length).toBeLessThan(140);
    expect(hit).not.toHaveProperty('note');
  });

  it('treats regex characters as text and handles an empty query', async () => {
    const client = await seed();
    expect(titles(await client.get(`/api/search?q=${encodeURIComponent('c++ (kurz')}`))).toEqual([
      'Naučit se C++ (kurz)',
    ]);
    expect((await client.get('/api/search?q=.*')).data.tasks).toEqual([]);
    expect((await client.get('/api/search?q=')).data).toEqual({ terms: [], tasks: [], total: 0 });
  });

  it('never returns another user’s tasks', async () => {
    await seed();
    const other = await ctx.signUp();
    expect((await other.get('/api/search?q=dlaz')).data.tasks).toEqual([]);
  });

  it('ranks every match, not the first 500 found: strong and best-placed matches come first (TS42)', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Chata');
    const tasks = ctx.mongo.db.collection('tasks');
    const template = await tasks.findOne({
      _id: await client.createTask(sectionId, 'Vzor', { note: 'zahrada' }),
    });
    // 510 slabých shod (jen v poznámce) v pořadí, ve kterém je databáze najde dřív; nejlépe
    // umístěné (nejmenší `rank`) až nakonec, za prvních 500.
    const weak = Array.from({ length: 510 }, (_, k) => 509 - k).map((i) => ({
      ...template,
      _id: uuid(),
      title: `Poznámka ${i}`,
      note: `Rozmyslet zahradu ${i}`,
      rank: `b${String(i).padStart(4, '0')}`,
    }));
    await tasks.insertMany(weak);
    await client.createTask(sectionId, 'Zahrada u chaty');

    const res = await client.get('/api/search?q=zahrad');
    expect(res.statusCode).toBe(200);
    expect(res.data.total).toBe(512);
    expect(titles(res)).toEqual([
      'Zahrada u chaty',
      'Vzor',
      ...Array.from({ length: 48 }, (_, i) => `Poznámka ${i}`),
    ]);
    expect(res.data.tasks[2].noteSnippet).toBe('Rozmyslet zahradu 0');
  });

  it('N24: open=1 keeps only open tasks and filters before picking the best results', async () => {
    const client = await ctx.signUp();
    const { sectionId } = await client.createProject('Dílna');
    const tasks = ctx.mongo.db.collection('tasks');
    const template = await tasks.findOne({
      _id: await client.createTask(sectionId, 'Hoblík hotový'),
    });
    await client.post(`/api/tasks/${template._id}/complete`);
    // 60 hotových shod v názvu má vyšší skóre než otevřená shoda jen v poznámce.
    await tasks.insertMany(
      Array.from({ length: 60 }, (_, i) => ({
        ...template,
        _id: uuid(),
        title: `Hoblík ${i}`,
        done: true,
        rank: `b${String(i).padStart(4, '0')}`,
      })),
    );
    await client.createTask(sectionId, 'Nabrousit', { note: 'hoblík a dláta' });

    const all = await client.get('/api/search?q=hoblik');
    expect(all.data.total).toBe(62);
    expect(titles(all)).not.toContain('Nabrousit');

    const open = await client.get('/api/search?q=hoblik&open=1');
    expect(open.statusCode).toBe(200);
    expect(titles(open)).toEqual(['Nabrousit']);
    expect(open.data.total).toBe(1);
    expect((await client.get('/api/search?q=hoblik&open=0')).data.total).toBe(62);
    expect((await client.get('/api/search?q=hoblik&open=ano')).statusCode).toBe(400);
  });
});

describe('view „Bez termínu“ (N27)', () => {
  it('open tasks of any depth without a due date, only active projects and sections, in project order', async () => {
    const client = await ctx.signUp();
    const a = await client.createProject('Byt');
    const b = await client.createProject('Chata');
    const archived = await client.createProject('Starý');
    const parent = await client.createTask(a.sectionId, 'Koupelna');
    await client.createTask(a.sectionId, 'Dlažba', { parentId: parent });
    await client.createTask(a.sectionId, 'S termínem', { due: TODAY });
    const done = await client.createTask(a.sectionId, 'Hotový');
    await client.post(`/api/tasks/${done}/complete`);
    const old = await client.createSection(a.id, 'Odložené');
    await client.createTask(old, 'V archivovaném oddílu');
    await client.post(`/api/sections/${old}/archive`);
    await client.createTask(b.sectionId, 'Okapy');
    await client.createTask(archived.sectionId, 'V archivu');
    await client.post(`/api/projects/${archived.id}/archive`);

    const res = await client.get('/api/views/no-due');
    expect(res.statusCode).toBe(200);
    // Po projektech v jejich pořadí (úrovně se řadí jako v N4: projekt, oddíl, pořadí úkolu).
    expect(titles(res).slice(0, 2).sort()).toEqual(['Dlažba', 'Koupelna']);
    expect(titles(res)[2]).toBe('Okapy');
    expect(res.data.truncated).toBe(false);
    const byTitle = new Map(res.data.tasks.map((t) => [t.title, t]));
    expect(byTitle.get('Dlažba').context).toMatchObject({
      projectName: 'Byt',
      parents: ['Koupelna'],
    });
    expect(byTitle.get('Koupelna').progress).toEqual({ done: 0, total: 1 });

    const other = await ctx.signUp();
    expect((await other.get('/api/views/no-due')).data.tasks).toEqual([]);
  });
});
