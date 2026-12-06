import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hash } from '@node-rs/argon2';
import { GenericContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { connectMongo } from '../src/db/mongo.js';
import { Client, testDbUrl, useApp, uuid } from './helpers.js';

/**
 * TS5: skripty služby `backup` (ops/backup) proti skutečné MongoDB: šifrovaná záloha →
 * obnova do jiné databáze → API nad obnovenou databází vrátí stejná data. Kontejner sdílí
 * síť s MongoDB z global-setup (localhost:27017) a běží ve stejném image jako v compose.
 * TS8: stejné přihlašování jako v produkci: záloha pod uživatelem `backup` (role backup) s heslem
 * v souboru, obnova pod rootem (role `backup` obnovovat nesmí).
 */
const ctx = useApp({ registration: 'open' });
/** @type {import('testcontainers').StartedTestContainer} */
let backup;

/** Spustí příkaz v kontejneru záloh. */
const run = (script, env = {}) => backup.exec(['bash', '-c', script], { env });
/** Obnova potřebuje roli restore: jako v ops/backup/restore.sh pod rootem z jiného souboru. */
const asRoot = { MONGO_RESTORE_PASSWORD_FILE: '/run/secrets/mongo_root_password' };
const files = async (dir = '/backup') =>
  (await run(`ls -A ${dir}`)).stdout.split('\n').filter(Boolean).sort();

beforeAll(async () => {
  const rootPassword = new URL(inject('mongoUrl')).password;
  const backupPassword = randomBytes(16).toString('hex');
  await ctx.mongo.client.db('admin').command({
    createUser: 'backup',
    pwd: backupPassword,
    roles: [{ role: 'backup', db: 'admin' }],
  });
  const image = await GenericContainer.fromDockerfile(
    fileURLToPath(new URL('../../../ops/backup', import.meta.url)),
  ).build('onward-backup:test', { deleteOnExit: false });
  backup = await image
    .withNetworkMode(`container:${inject('mongoContainerId')}`)
    .withCopyContentToContainer([
      { content: backupPassword, target: '/run/secrets/mongo_backup_password', mode: 0o400 },
      { content: rootPassword, target: '/run/secrets/mongo_root_password', mode: 0o400 },
    ])
    .withEnvironment({
      MONGO_URL: `mongodb://backup@localhost:27017/${ctx.mongo.db.databaseName}?directConnection=true&authSource=admin`,
      MONGO_PASSWORD_FILE: '/run/secrets/mongo_backup_password',
    })
    .withCommand(['sleep', 'infinity'])
    .start();
  await run('mkdir -p /backup /remote && age-keygen -o /root/key.txt 2>/dev/null');
}, 300_000);

afterAll(async () => {
  await backup?.stop();
});

/** API nad obnovenou databází; po testu databázi smaže. */
async function withRestoredApi(dbName, use) {
  const mongo = await connectMongo(testDbUrl(dbName));
  const app = await buildApp({
    mongo,
    config: { sessionKey: randomBytes(32), cookieSecure: false },
  });
  try {
    await use(app);
  } finally {
    await app.close();
    await mongo.db.dropDatabase();
    await mongo.client.close();
  }
}

describe('zálohy (TS5)', () => {
  it('šifrovaná záloha jde obnovit do jiné databáze a API v ní najde účet i data', async () => {
    const email = `${uuid()}@test.cz`;
    const password = 'zaloha-a-obnova-2026';
    const client = new Client(ctx.app);
    expect((await client.post('/api/auth/register', { email, password })).statusCode).toBe(200);
    const { id, sectionId } = await client.createProject('Zálohovaný projekt');
    await client.createTask(sectionId, 'Úkol v záloze', { note: 'Tajná poznámka' });

    const recipient = (await run('age-keygen -y /root/key.txt')).stdout.trim();
    const once = await run('backup --once', { BACKUP_AGE_RECIPIENTS: recipient });
    expect(once.exitCode, once.output).toBe(0);
    const [archive, ...rest] = (await files()).filter((name) => name.startsWith('onward-'));
    expect(rest).toEqual([]);
    expect(archive).toMatch(/^onward-\d{4}-\d{2}-\d{2}T\d{6}Z\.archive\.gz\.age$/);
    // Na disku jen šifrovaný obsah (hlavička age), žádný mongodump.
    expect((await run(`head -c 21 /backup/${archive}`)).stdout).toBe('age-encryption.org/v1');
    expect((await run('backup-healthcheck')).exitCode).toBe(0);

    // Uživatel `backup` smí zálohovat, ne obnovovat; bez hesla se obnova ani nepokusí.
    const noRestoreRole = await run(
      `restore --identity /root/key.txt --to-db nope /backup/${archive}`,
    );
    expect(noRestoreRole.exitCode).toBe(2);
    expect(noRestoreRole.stderr).toContain('MONGO_RESTORE_PASSWORD_FILE');
    const asBackupUser = await run(
      `restore --identity /root/key.txt --to-db nope /backup/${archive}`,
      {
        ...asRoot,
        MONGO_RESTORE_USER: 'backup',
        MONGO_RESTORE_PASSWORD_FILE: '/run/secrets/mongo_backup_password',
      },
    );
    expect(asBackupUser.exitCode).not.toBe(0);
    expect(asBackupUser.output).toContain('not authorized');

    // Bez klíče obnova neproběhne.
    const noKey = await run(`restore --to-db x_${uuid().slice(0, 8)} /backup/${archive}`, asRoot);
    expect(noKey.exitCode).not.toBe(0);
    expect(noKey.stderr).toContain('--identity');

    const target = `${ctx.mongo.db.databaseName}_restored`;
    const { user } = (await client.get('/api/auth/me')).data;
    const livePassword = 'nove-heslo-pred-obnovou';
    const existing = ctx.mongo.client.db(target);
    await existing.collection('users').insertOne({
      _id: user.id,
      email,
      passwordHash: await hash(livePassword),
    });
    const currentSid = uuid();
    await existing.collection('sessions').insertOne({ _id: currentSid, userId: user.id });
    const restored = await run(
      `restore --identity /root/key.txt --to-db ${target} /backup/${archive}`,
      asRoot,
    );
    expect(restored.exitCode, restored.output).toBe(0);
    await withRestoredApi(target, async (app) => {
      const reader = new Client(app);
      const { db } = app.mongo;
      expect(await db.collection('sessions').countDocuments()).toBe(0);
      expect(await db.listCollections({ name: /^restore_users_/ }).toArray()).toHaveLength(0);
      const legacy = app.encodeSecureSession(app.createSecureSession({ userId: user.id, sv: 0 }));
      const legacyClient = Object.assign(new Client(app), {
        cookie: `onward_session=${encodeURIComponent(legacy)}`,
      });
      expect((await legacyClient.get('/api/auth/me')).data.code).toBe('SESSION_REVOKED');
      expect((await reader.post('/api/auth/login', { email, password })).statusCode).toBe(401);
      expect(
        (await reader.post('/api/auth/login', { email, password: livePassword })).statusCode,
      ).toBe(200);
      const { projects } = (await reader.get('/api/projects')).data;
      expect(projects.map((p) => p.name)).toEqual(['Zálohovaný projekt']);
      const { tasks } = await reader.project(id);
      expect(tasks.map((t) => [t.title, t.note])).toEqual([['Úkol v záloze', 'Tajná poznámka']]);
    });

    // Dešifrování mimo server: archiv přijde na stdin, klíč na server nemusí.
    const piped = `${ctx.mongo.db.databaseName}_piped`;
    const fromStdin = await run(
      `age -d -i /root/key.txt /backup/${archive} | restore --to-db ${piped} -`,
      asRoot,
    );
    expect(fromStdin.exitCode, fromStdin.output).toBe(0);
    await withRestoredApi(piped, async (app) => {
      const reader = new Client(app);
      expect((await reader.post('/api/auth/login', { email, password })).statusCode).toBe(401);
      const reset = 'nove-heslo-po-obnove';
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL('../src/cli/create-user.js', import.meta.url)), '--email', email],
        { env: { ...process.env, MONGO_URL: testDbUrl(piped) }, input: `${reset}\n` },
      );
      expect((await reader.post('/api/auth/login', { email, password: reset })).statusCode).toBe(
        200,
      );
      expect(await app.mongo.db.collection('tasks').countDocuments()).toBe(
        await ctx.mongo.db.collection('tasks').countDocuments(),
      );
    });
  });

  it('selhání nic nesmaže ani neoznačí jako úspěch; staré zálohy maže až úspěšný běh', async () => {
    await run('rm -rf /backup/* /backup/.[!.]*');
    await run("touch -d '15 days ago' /backup/onward-2000-01-01T000000Z.archive.gz");

    const invalidRetention = await run('backup --once', { BACKUP_KEEP_DAYS: '00' });
    expect(invalidRetention.exitCode).toBe(2);
    expect(invalidRetention.stderr).toContain('BACKUP_KEEP_DAYS');
    expect(await files()).toEqual(['onward-2000-01-01T000000Z.archive.gz']);

    const failed = await run('backup --once', {
      MONGO_URL: 'mongodb://localhost:1/onward?directConnection=true&serverSelectionTimeoutMS=1000',
    });
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr).toContain('FAILED');
    // Žádný neúplný archiv, stará záloha zůstala, značka úspěchu nevznikla.
    expect(await files()).toEqual(['onward-2000-01-01T000000Z.archive.gz']);
    const unhealthy = await run('backup-healthcheck');
    expect(unhealthy.exitCode).toBe(1);
    expect(unhealthy.stdout).toContain('no successful backup');

    // Špatné heslo: záloha selže a heslo se nikde nevypíše.
    await run('printf %s wrong-pw-1234 > /tmp/wrong-password');
    const wrongPassword = await run('backup --once', {
      MONGO_PASSWORD_FILE: '/tmp/wrong-password',
    });
    expect(wrongPassword.exitCode).not.toBe(0);
    expect(wrongPassword.stderr).toContain('FAILED');
    expect(wrongPassword.output).not.toContain('wrong-pw-1234');
    expect(await files()).toEqual(['onward-2000-01-01T000000Z.archive.gz']);

    const ok = await run('backup --once');
    expect(ok.exitCode, ok.output).toBe(0);
    expect(ok.stderr).toContain('not encrypted');
    const after = await files();
    expect(after).toEqual(['.last-success', expect.stringMatching(/^onward-.*\.archive\.gz$/)]);
    expect((await run('backup-healthcheck')).exitCode).toBe(0);

    // Záloha starší než interval + 2 h = nezdravá služba.
    await run("touch -d '2 days ago' /backup/.last-success");
    const stale = await run('backup-healthcheck');
    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toMatch(/last successful backup \d+s ago/);
  });

  it('kopie mimo server: jen šifrovaně, se stejnou lhůtou mazání', async () => {
    const plain = await run('backup --once', { BACKUP_RCLONE_REMOTE: '/remote' });
    expect(plain.exitCode).toBe(1);
    expect(plain.stderr).toContain('needs BACKUP_AGE_RECIPIENTS');

    // rclone s místní cestou místo cloudového úložiště (stejné příkazy copyto a delete).
    await run("touch -d '15 days ago' /remote/onward-2000-01-01T000000Z.archive.gz.age");
    const recipient = (await run('age-keygen -y /root/key.txt')).stdout.trim();
    const copied = await run('backup --once', {
      BACKUP_AGE_RECIPIENTS: recipient,
      BACKUP_RCLONE_REMOTE: '/remote',
    });
    expect(copied.exitCode, copied.output).toBe(0);
    const remote = await files('/remote');
    expect(remote).toEqual([expect.stringMatching(/^onward-.*\.archive\.gz\.age$/)]);
    expect(await files()).toContain(remote[0]);
  });
});
