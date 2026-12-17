import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrations.js';
import { PLANS, TRIAL_DAYS } from '../src/plans.js';
import { Client, testDbUrl, useApp, uuid } from './helpers.js';

/** F1: tarify free / paid. Kvóty instance jsou výchozí (`DEFAULT_QUOTAS`), free je pod nimi. */
const ctx = useApp({ registration: 'open' });
const DAY = 86_400_000;
const FREE = PLANS.free.quotas;

const users = () => ctx.mongo.db.collection('users');
const userOf = async (client) => (await client.get('/api/auth/me')).data.user;
const setPlan = async (client, fields) =>
  users().updateOne({ _id: (await userOf(client)).id }, { $set: fields });

const newProject = (client, name) =>
  client.post('/api/projects', { id: uuid(), name, sections: [{ id: uuid(), name: 'Úkoly' }] });

const expectPlanQuota = (res, quota, plan = 'free') => {
  expect(res.statusCode).toBe(403);
  expect(res.data.code).toBe('QUOTA_EXCEEDED');
  expect(res.data.issues[0]).toMatchObject({ quota, limit: FREE[quota], plan });
};

/** Spustí CLI `set-plan.js` nad testovací databází. */
function planCli(...args) {
  const cli = fileURLToPath(new URL('../src/cli/set-plan.js', import.meta.url));
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cli, ...args],
      { env: { ...process.env, MONGO_URL: testDbUrl(ctx.dbName), MONGO_PASSWORD_FILE: '' } },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
}

describe('tarif účtu (F1)', () => {
  it('registrace: free se zkušební dobou paid na 14 dní; po ní free', async () => {
    const client = new Client(ctx.app);
    const email = `${uuid()}@test.cz`;
    const res = await client.post('/api/auth/register', { email, password: 'dlouhe-heslo-2026' });
    expect(res.statusCode).toBe(200);
    const { plan } = res.data.user;
    expect(plan).toMatchObject({ id: 'paid', trial: true, features: PLANS.paid.features });
    const until = Date.parse(plan.until) - Date.now();
    expect(until).toBeGreaterThan((TRIAL_DAYS - 1) * DAY);
    expect(until).toBeLessThanOrEqual(TRIAL_DAYS * DAY);
    expect(await users().findOne({ email })).toMatchObject({ plan: 'free', planUntil: null });

    await users().updateOne({ email }, { $set: { trialUntil: new Date(Date.now() - 1000) } });
    expect((await userOf(client)).plan).toEqual({
      id: 'free',
      trial: false,
      until: null,
      features: PLANS.free.features,
    });
  });

  it('placený tarif s koncem po `planUntil` sám přejde na free', async () => {
    const until = new Date(Date.now() + 5 * DAY);
    const client = await ctx.signUp(undefined, undefined, { planUntil: until });
    expect((await userOf(client)).plan).toMatchObject({
      id: 'paid',
      trial: false,
      until: until.toISOString(),
    });
    await setPlan(client, { planUntil: new Date(Date.now() - 1000) });
    expect((await userOf(client)).plan.id).toBe('free');
  });

  it('free: kvóty tarifu platí pro příkazy i import; chyba nese tarif', async () => {
    const client = await ctx.signUp(undefined, undefined, { plan: 'free' });
    for (let i = 0; i < FREE.projects; i++)
      expect((await newProject(client, `P${i}`)).statusCode).toBe(200);
    expectPlanQuota(await newProject(client, 'navíc'), 'projects');

    const imported = await client.post('/api/import', {
      format: 'csv',
      name: 'Import',
      content: 'TITLE\nÚkol',
    });
    expectPlanQuota(imported, 'projects');

    // Placený tarif má kvóty instance: stejný účet hned může pokračovat.
    await setPlan(client, { plan: 'paid' });
    expect((await newProject(client, 'navíc')).statusCode).toBe(200);
  });

  it('přechod na free nic nesmaže: obsah nad limitem jde číst, upravit a mazat, ne rozšiřovat', async () => {
    const client = await ctx.signUp();
    const projects = [];
    for (let i = 0; i < FREE.projects + 2; i++) projects.push(await client.createProject(`P${i}`));
    const [first, second] = projects;
    const taskId = await client.createTask(first.sectionId, 'Úkol');

    await setPlan(client, { plan: 'free' });
    expect((await client.get('/api/projects')).data.projects).toHaveLength(FREE.projects + 2);
    expect((await client.task(first.id, taskId)).title).toBe('Úkol');
    expect((await client.patch(`/api/tasks/${taskId}`, { title: 'Upraveno' })).statusCode).toBe(
      200,
    );
    expect((await client.post(`/api/tasks/${taskId}/complete`)).statusCode).toBe(200);
    expectPlanQuota(await newProject(client, 'navíc'), 'projects');
    // Export zůstává v obou tarifech.
    expect((await client.get('/api/export')).statusCode).toBe(200);

    const removed = await client.delete(`/api/projects/${second.id}`);
    expect(removed.statusCode).toBe(200);
    // Obnovení smazaného by účet nad limitem rozšířilo.
    expectPlanQuota(await client.post(`/api/ops/${removed.data.opId}/undo`), 'projects');

    await setPlan(client, { plan: 'paid' });
    expect((await client.post(`/api/ops/${removed.data.opId}/undo`)).statusCode).toBe(200);
    expect((await client.get('/api/projects')).data.projects).toHaveLength(FREE.projects + 2);
    expect((await client.task(first.id, taskId)).title).toBe('Upraveno');
  });

  it('„Nadcházející“: free nejvýš 14 dní, delší rozsah 403 PLAN_REQUIRED; paid až 90', async () => {
    const free = await ctx.signUp(undefined, undefined, { plan: 'free' });
    expect((await free.get('/api/views/upcoming?days=14')).statusCode).toBe(200);
    const denied = await free.get('/api/views/upcoming?days=30');
    expect(denied.statusCode).toBe(403);
    expect(denied.data).toMatchObject({
      code: 'PLAN_REQUIRED',
      issues: [{ feature: 'upcomingRange', limit: 14 }],
    });
    const paid = await ctx.signUp();
    expect((await paid.get('/api/views/upcoming?days=90')).statusCode).toBe(200);
  });

  it('GET /api/auth/plan: tarif, kvóty tarifu a čerpání', async () => {
    const client = await ctx.signUp(undefined, undefined, { plan: 'free' });
    const { sectionId } = await client.createProject('P');
    await client.createTask(sectionId, 'Úkol', { note: 'ahoj' });
    const res = await client.get('/api/auth/plan');
    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({
      plan: { id: 'free', trial: false, until: null, features: PLANS.free.features },
      quotas: FREE,
      usage: {
        projects: 1,
        sections: 1,
        tasks: 1,
        noteBytes: 4,
        retainedBytes: expect.any(Number),
        labels: 0,
      },
    });
  });

  it('migrace: účty z doby před tarify dostanou paid bez konce, nové účty se nemění', async () => {
    const old = `${uuid()}@test.cz`;
    await users().insertOne({ _id: uuid(), email: old, opSeq: 0, createdAt: new Date() });
    const client = await ctx.signUp(undefined, undefined, { plan: 'free' });
    await ctx.mongo.db.collection('migrations').deleteOne({ _id: 'f1-account-plan' });
    expect(await runMigrations(ctx.mongo.db)).toEqual(['f1-account-plan']);
    expect(await users().findOne({ email: old })).toMatchObject({
      plan: 'paid',
      planUntil: null,
      trialUntil: null,
    });
    expect((await userOf(client)).plan.id).toBe('free');
  });

  it('CLI user:plan nastaví paid s koncem, free a ukončí zkušební dobu; špatný vstup odmítne', async () => {
    const email = `${uuid()}@test.cz`;
    const client = await ctx.signUp(email, undefined, {
      plan: 'free',
      trialUntil: new Date(Date.now() + DAY),
    });

    const paid = await planCli('--email', email, '--plan', 'paid', '--until', '2099-01-31');
    expect(paid.code).toBe(0);
    expect(paid.stdout).toContain('paid do 2099-02-01T00:00:00.000Z');
    expect((await userOf(client)).plan).toMatchObject({
      id: 'paid',
      trial: false,
      until: '2099-02-01T00:00:00.000Z',
    });

    expect((await planCli('--email', email, '--plan', 'free')).code).toBe(0);
    expect(await users().findOne({ email })).toMatchObject({
      plan: 'free',
      planUntil: null,
      trialUntil: null,
    });
    expect((await userOf(client)).plan.id).toBe('free');
    expect((await planCli('--email', email)).stdout).toContain(`Tarif účtu ${email}: free.`);

    expect((await planCli('--email', email, '--plan', 'gold')).code).toBe(1);
    expect((await planCli('--email', email, '--plan', 'free', '--until', '2099-01-31')).code).toBe(
      1,
    );
    expect((await planCli('--email', email, '--plan', 'paid', '--until', '2001-01-31')).code).toBe(
      1,
    );
    expect((await planCli('--email', email, '--plan', 'paid', '--until', '2099-02-30')).code).toBe(
      1,
    );
    expect((await planCli('--email', `${uuid()}@test.cz`, '--plan', 'paid')).code).toBe(1);
    expect((await users().findOne({ email })).plan).toBe('free');
  });
});
