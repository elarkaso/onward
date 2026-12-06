import { BACKUP_MEDIA_TYPE, IMPORT_LIMITS } from '@onward/domain';
import { expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();
const restore = (client, payload) =>
  ctx.app.inject({
    method: 'POST',
    url: '/api/import/backup',
    payload,
    headers: { cookie: client.cookie, 'content-type': BACKUP_MEDIA_TYPE },
  });

it('restores a backup larger than the legacy JSON limit as copies and undoes it', async () => {
  const original = await ctx.signUp();
  const { id, sectionId } = await original.createProject('Velký projekt');
  const parentId = await original.createTask(sectionId, 'Rodič');
  const db = ctx.mongo.db;
  const parent = await db.collection('tasks').findOne({ _id: parentId });
  // Validní účet s poznámkami nad limitem 10 MiB; nevytvářet stovky HTTP transakcí.
  const sample = 'ž'.repeat(20_000);
  const count = Math.ceil(IMPORT_LIMITS.bytes / Buffer.byteLength(sample));
  for (let offset = 0; offset < count; offset += 32) {
    await db.collection('tasks').insertMany(
      Array.from({ length: Math.min(32, count - offset) }, (_, n) => ({
        ...parent,
        _id: uuid(),
        title: `Dítě ${offset + n}`,
        parentId,
        note: sample,
      })),
    );
  }
  const response = await original.get('/api/export?format=jsonl');
  expect(response.statusCode).toBe(200);
  expect(response.headers['content-type']).toContain(BACKUP_MEDIA_TYPE);
  expect(Buffer.byteLength(response.body)).toBeGreaterThan(IMPORT_LIMITS.bytes);
  const destination = await ctx.signUp();
  const imported = await restore(destination, response.body);
  expect(imported.statusCode, imported.statusCode === 200 ? '' : imported.body).toBe(200);
  const {
    projectIds: [copy],
    opId,
    counts,
  } = imported.json();
  expect(counts).toEqual({ projects: 1, sections: 1, tasks: count + 1 });
  expect(copy).not.toBe(id);
  const copyParent = await db.collection('tasks').findOne({ projectId: copy, parentId: null });
  const copyChild = await db.collection('tasks').findOne({ projectId: copy, title: 'Dítě 0' });
  expect(copyChild).toMatchObject({
    parentId: copyParent._id,
    sectionId: copyParent.sectionId,
    note: sample,
  });
  expect((await destination.post(`/api/ops/${opId}/undo`)).statusCode).toBe(200);
  expect(await db.collection('tasks').countDocuments({ projectId: copy })).toBe(0);
  expect((await original.get('/api/projects')).data.projects.map((p) => p._id)).toEqual([id]);
});

it('rejects a truncated backup without creating any project', async () => {
  const client = await ctx.signUp();
  await client.createProject('Před importem');
  const backup = await client.get('/api/export?format=jsonl');
  const truncated = backup.body.slice(0, backup.body.lastIndexOf('{"kind":"end"}'));
  const result = await restore(client, truncated);
  expect(result.statusCode).toBe(400);
  expect(result.json()).toMatchObject({
    code: 'IMPORT_INVALID',
    issues: [{ reason: 'INVALID_JSON' }],
  });
  expect(await ctx.mongo.db.collection('projects').countDocuments({ name: 'Před importem' })).toBe(
    1,
  );
});
