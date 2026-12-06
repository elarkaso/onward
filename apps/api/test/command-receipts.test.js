import { expect, it, vi } from 'vitest';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();
const key = (at = Date.now()) => `${at}:${uuid()}`;
const send = (client, id, requestId, method = 'DELETE', payload) =>
  ctx.app.inject({
    method,
    url: `/api/tasks/${id}`,
    payload,
    headers: { cookie: client.cookie, 'idempotency-key': requestId },
  });

it('retries before commit and after losing the response without deleting or recording twice', async () => {
  const client = await ctx.signUp();
  const { id, sectionId } = await client.createProject();
  const task = await client.createTask(sectionId, 'Smazat');
  const requestId = key();
  const before = await client.project(id);
  const select = vi.spyOn(ctx.mongo.db, 'collection').mockImplementationOnce(() => {
    throw new Error('test: temporary backend outage before commit');
  });
  try {
    expect((await send(client, task, requestId)).statusCode).toBe(500);
  } finally {
    select.mockRestore();
  }
  expect((await client.project(id)).project.rev).toBe(before.project.rev);

  const [a, b] = await Promise.all([send(client, task, requestId), send(client, task, requestId)]);
  expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
  expect(a.json().opId).toBeTruthy();
  expect(b.json().opId).toBe(a.json().opId);
  expect([a.json().replayed, b.json().replayed].filter(Boolean)).toHaveLength(1);
  const retry = await send(client, task, requestId);
  expect(retry.json()).toMatchObject({ opId: a.json().opId, replayed: true, projectIds: [id] });
  expect(await client.project(id)).toMatchObject({
    project: { rev: before.project.rev + 1 },
    tasks: [],
  });
  const mismatch = await send(client, uuid(), requestId);
  expect(mismatch.statusCode).toBe(409);
  expect(mismatch.json().code).toBe('COMMAND_KEY_CONFLICT');
  const expired = await send(client, task, key(Date.now() - 15 * 86_400_000));
  expect(expired.statusCode).toBe(409);
  expect(expired.json().code).toBe('COMMAND_EXPIRED');
  const other = await ctx.signUp();
  expect((await send(other, task, requestId)).statusCode).toBe(404);
});
