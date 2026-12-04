import { parseCsv } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();

/** Projekt s oddílem, úkolem a pod-úkolem; vrátí jeho id. */
async function seed(client, name = 'Rekonstrukce') {
  const { id, sectionId } = await client.createProject(name);
  const parent = await client.createTask(sectionId, 'Dlažba', {
    priority: 'high',
    due: '2026-12-24',
  });
  await client.createTask(sectionId, 'Změřit', { parentId: parent });
  await client.createSection(id, 'Později');
  return id;
}

/** Struktura projektu bez id a časů pro porovnání kopie s originálem. */
const shape = ({ sections, tasks }) => ({
  sections: sections.map((s) => s.name).sort(),
  tasks: tasks
    .map((t) => {
      const parent = tasks.find((p) => p._id === t.parentId);
      return `${parent?.title ?? '-'} > ${t.title} ${t.priority} ${t.due} ${t.done}`;
    })
    .sort(),
});

describe('JSON export (N2)', () => {
  it('downloads all own projects including the archive as an attachment', async () => {
    const client = await ctx.signUp();
    await seed(client, 'Aktivní');
    const archived = await seed(client, 'Archivovaný');
    await client.post(`/api/projects/${archived}/archive`);

    const res = await client.get('/api/export');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="onward-zaloha-\d{4}-\d{2}-\d{2}\.json"/,
    );
    expect(res.data).toMatchObject({ format: 'onward-export', version: 1 });
    expect(res.data.projects.map((p) => p.status).sort()).toEqual(['active', 'archived']);
    expect(res.data.tasks).toHaveLength(4);
    expect(res.data.tasks[0]).not.toHaveProperty('ownerId');
  });

  it('exports only the data of the signed-in user', async () => {
    const owner = await ctx.signUp();
    await seed(owner);
    const other = await ctx.signUp();
    expect((await other.get('/api/export')).data.projects).toEqual([]);
  });
});

describe('import (N2)', () => {
  it('restores a JSON backup as new projects with the same structure, and undo removes them', async () => {
    const client = await ctx.signUp();
    const original = await seed(client);
    const backup = (await client.get('/api/export')).data;

    const res = await client.post('/api/import', { format: 'json', data: backup });
    expect(res.statusCode).toBe(200);
    expect(res.data.projectIds).toHaveLength(1);
    const [copyId] = res.data.projectIds;
    expect(copyId).not.toBe(original);
    expect(shape(await client.project(copyId))).toEqual(shape(await client.project(original)));

    const undo = await client.post(`/api/ops/${res.data.opId}/undo`);
    expect(undo.statusCode).toBe(200);
    expect((await client.get(`/api/projects/${copyId}`)).statusCode).toBe(404);
    expect(await ctx.mongo.db.collection('tasks').countDocuments({ projectId: copyId })).toBe(0);
  });

  it('imports a project CSV exported by Onward (round trip)', async () => {
    const client = await ctx.signUp();
    const original = await seed(client, 'Byt');
    const csv = await client.get(`/api/projects/${original}/export.csv`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain("filename*=UTF-8''Byt.csv");
    expect(parseCsv(csv.body)[0][0]).toBe('TYPE');

    const res = await client.post('/api/import', {
      format: 'csv',
      name: 'Byt 2',
      content: csv.body,
    });
    const copy = await client.project(res.data.projectIds[0]);
    expect(copy.project.name).toBe('Byt 2');
    expect(shape(copy)).toEqual(shape(await client.project(original)));
  });

  it('imports a CSV from another app and returns warnings for what it could not read', async () => {
    const client = await ctx.signUp();
    const content =
      'TYPE,CONTENT,PRIORITY,INDENT,DATE\nsection,Cesta\ntask,Letenky,1,1,every day\n';
    const res = await client.post('/api/import', { format: 'csv', name: 'Japonsko', content });
    expect(res.statusCode).toBe(200);
    expect(res.data.warnings).toEqual([{ code: 'DATE_IGNORED', line: 3, value: 'every day' }]);
    const project = await client.project(res.data.projectIds[0]);
    expect(project.sections.map((s) => s.name)).toEqual(['Cesta']);
    expect(project.tasks[0]).toMatchObject({ title: 'Letenky', priority: 'high', due: null });
  });

  it('names what the import fills in by itself in the requested language (N8)', async () => {
    const client = await ctx.signUp();
    const res = await client.post('/api/import', {
      format: 'csv',
      name: '',
      content: 'CONTENT\nA',
      locale: 'en',
    });
    const project = await client.project(res.data.projectIds[0]);
    expect(project.project.name).toBe('Import');
    expect(project.sections.map((s) => s.name)).toEqual(['Tasks']);

    const json = await client.post('/api/import', {
      format: 'json',
      data: {
        format: 'onward-export',
        version: 1,
        projects: [{ _id: 'p', name: '' }],
        sections: [],
        tasks: [],
      },
      locale: 'en',
    });
    expect(json.statusCode).toBe(200);
    const fromJson = await client.project(json.data.projectIds[0]);
    expect(fromJson.project.name).toBe('Untitled');
    expect(fromJson.sections.map((s) => s.name)).toEqual(['Tasks']);
  });

  it('puts imported projects after the existing ones', async () => {
    const client = await ctx.signUp();
    await client.createProject('První');
    await client.post('/api/import', { format: 'csv', name: 'Druhý', content: 'CONTENT\nA' });
    const names = (await client.get('/api/projects')).data.projects.map((p) => p.name);
    expect(names).toEqual(['První', 'Druhý']);
  });

  it('rejects an unusable file with 400 IMPORT_INVALID and a reason, nothing is written', async () => {
    const client = await ctx.signUp();
    const cases = [
      [{ format: 'json', data: { hello: 'world' } }, 'NOT_ONWARD_EXPORT'],
      [{ format: 'csv', name: 'x', content: 'foo,bar\n1,2' }, 'NO_TITLE_COLUMN'],
    ];
    for (const [body, reason] of cases) {
      const res = await client.post('/api/import', body);
      expect(res.statusCode).toBe(400);
      expect(res.data).toMatchObject({ code: 'IMPORT_INVALID', issues: [{ reason }] });
    }
    expect((await client.post('/api/import', { format: 'xml' })).data.code).toBe('VALIDATION');
    expect((await client.get('/api/projects')).data.projects).toEqual([]);
  });

  it('accepts files larger than the default body limit', async () => {
    const client = await ctx.signUp();
    const rows = Array.from({ length: 3000 }, (_, i) => `Úkol číslo ${i} ${'x'.repeat(80)}`);
    const content = `CONTENT\n${rows.join('\n')}`;
    expect(content.length).toBeGreaterThan(256 * 1024);
    const res = await client.post('/api/import', { format: 'csv', name: 'Velký', content });
    expect(res.statusCode).toBe(200);
    expect(
      await ctx.mongo.db.collection('tasks').countDocuments({ projectId: res.data.projectIds[0] }),
    ).toBe(3000);
  });

  it('CSV export of a foreign project is 404', async () => {
    const owner = await ctx.signUp();
    const project = await seed(owner);
    const other = await ctx.signUp();
    expect((await other.get(`/api/projects/${project}/export.csv`)).statusCode).toBe(404);
    expect((await other.get(`/api/projects/${uuid()}/export.csv`)).statusCode).toBe(404);
  });

  it('requires login', async () => {
    const client = await ctx.signUp();
    await client.post('/api/auth/logout');
    expect((await client.get('/api/export')).statusCode).toBe(401);
    expect(
      (await client.post('/api/import', { format: 'csv', name: 'x', content: 'CONTENT\nA' }))
        .statusCode,
    ).toBe(401);
  });
});
