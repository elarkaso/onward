import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hash } from '@node-rs/argon2';
import { GenericContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { connectMongo } from '../src/db/mongo.js';
import { measureUsage } from '../src/db/usage.js';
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
    .withCopyFilesToContainer([
      {
        source: fileURLToPath(new URL('../../../ops/backup/prepare-dir.sh', import.meta.url)),
        target: '/prepare-dir.sh',
        mode: 0o755,
      },
    ])
    .withEnvironment({
      MONGO_URL: `mongodb://backup@localhost:27017/${ctx.mongo.db.databaseName}?directConnection=true&authSource=admin`,
      MONGO_PASSWORD_FILE: '/run/secrets/mongo_backup_password',
    })
    // Image běží jako `mongodb`; příprava (mkdir, klíč age) a ostatní testy potřebují root.
    // Neprivilegovaný běh pokrývá test „bez root“ níž.
    .withUser('0:0')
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
    // Ostrá databáze s novějším heslem: kandidát ho smí převzít jen přes --credentials-from.
    const live = `${ctx.mongo.db.databaseName}_live`;
    const liveDb = ctx.mongo.client.db(live);
    await liveDb.collection('users').insertOne({
      _id: user.id,
      email,
      passwordHash: await hash(livePassword),
    });
    await liveDb.collection('sessions').insertOne({ _id: uuid(), userId: user.id });
    const restored = await run(
      `restore --identity /root/key.txt --credentials-from ${live} --to-db ${target} /backup/${archive}`,
      asRoot,
    );
    expect(restored.exitCode, restored.output).toBe(0);
    expect(restored.stdout.trim()).toBe(target);
    // Ostrá databáze zůstala beze změny.
    expect(await liveDb.collection('users').countDocuments()).toBe(1);
    expect(await liveDb.collection('sessions').countDocuments()).toBe(1);
    await liveDb.dropDatabase();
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

describe('obnova do kandidáta (TS40) a soukromé zálohy (TS38)', () => {
  const sourceName = () => ctx.mongo.db.databaseName;
  const created = [];
  const candidate = (suffix) => {
    const name = `${sourceName()}_${suffix}`;
    created.push(name);
    return name;
  };
  const adminDb = () => ctx.mongo.client.db('admin');
  const databases = async () =>
    (await adminDb().admin().listDatabases()).databases.map((database) => database.name);
  /** Počty dokumentů ve všech kolekcích databáze (otisk pro „beze změny“). */
  const fingerprint = async (name) => {
    const db = ctx.mongo.client.db(name);
    const entries = [];
    for (const { name: collection } of await db.listCollections().toArray()) {
      entries.push([collection, await db.collection(collection).countDocuments()]);
    }
    return entries.sort();
  };
  const restore = (args) => run(`restore ${args}`, asRoot);
  const archiveHash = 'archive-hash-nesmi-do-kandidata';
  const liveHash = 'zive-aktualni-heslo';
  const ids = { kept: uuid(), moved: uuid(), unknown: uuid() };
  const emails = {
    kept: `${uuid()}@test.cz`,
    moved: `${uuid()}@test.cz`,
    unknown: `${uuid()}@test.cz`,
  };
  /** @type {string} */
  let plainArchive;
  let live;

  beforeAll(async () => {
    const users = ctx.mongo.db.collection('users');
    await users.insertMany(
      ['kept', 'moved', 'unknown'].map((key) => ({
        _id: ids[key],
        email: emails[key],
        passwordHash: archiveHash,
        legacySessionsDisabled: false,
      })),
    );
    await ctx.mongo.db.collection('sessions').insertOne({ _id: uuid(), userId: ids.kept });
    await ctx.mongo.db.collection('ts40_notes').insertMany([{ n: 1 }, { n: 2 }, { n: 3 }]);

    live = candidate('live');
    await ctx.mongo.client
      .db(live)
      .collection('users')
      .insertMany([
        { _id: ids.kept, email: emails.kept, passwordHash: liveHash },
        // Stejné ID, jiný e-mail: nejde o týž účet, heslo se nepřebírá.
        { _id: ids.moved, email: `jiny-${emails.moved}`, passwordHash: liveHash },
      ]);

    await run('rm -rf /plain /enc && mkdir -m 0755 /plain /enc');
    // Starší nešifrovaný archiv z doby před TS38: běh ho zabezpečí zpětně.
    await run('touch /plain/onward-2000-01-01T000000Z.archive.gz && chmod 0644 /plain/onward-*');
    await run('touch /plain/.partial-old && chmod 0644 /plain/.partial-old');
    const once = await run('backup --once', { BACKUP_DIR: '/plain' });
    expect(once.exitCode, once.output).toBe(0);
    plainArchive = (await files('/plain'))
      .filter((name) => /^onward-20\d\d-/.test(name) && !name.startsWith('onward-2000'))
      .at(-1);
  }, 120_000);

  afterAll(async () => {
    await ctx.mongo.db.collection('ts40_notes').drop();
    for (const name of created) await ctx.mongo.client.db(name).dropDatabase();
  });

  it('záloha je soukromá: složka 0700, rozpracované i hotové soubory 0600, i nešifrovaná', async () => {
    const modes = async (dir) =>
      (await run(`stat -c '%a %n' ${dir} ${dir}/* ${dir}/.[!.]*`)).stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => line.replace(/ \/.*\//, ' '));
    expect(await modes('/plain')).toEqual(
      expect.arrayContaining([
        '700 /plain',
        '600 onward-2000-01-01T000000Z.archive.gz',
        '600 .partial-old',
        '600 .last-success',
      ]),
    );
    expect(await modes('/plain')).toContain(`600 ${plainArchive}`);
    expect((await files('/plain')).filter((name) => name.startsWith('.partial-'))).toEqual([
      '.partial-old',
    ]);

    const recipient = (await run('age-keygen -y /root/key.txt')).stdout.trim();
    const encrypted = await run('backup --once', {
      BACKUP_DIR: '/enc',
      BACKUP_AGE_RECIPIENTS: recipient,
    });
    expect(encrypted.exitCode, encrypted.output).toBe(0);
    const [age] = (await files('/enc')).filter((name) => name.endsWith('.age'));
    expect(await modes('/enc')).toEqual(expect.arrayContaining(['700 /enc', `600 ${age}`]));
  });

  it('bez root (TS45): záloha složku vlastníka zapíše soukromě, cizí (root) složku odmítne srozumitelně', async () => {
    const unprivileged = { user: '1000:1000' };
    await run(
      'install -m 0444 /run/secrets/mongo_backup_password /tmp/backup-pw && ' +
        'install -d -o 1000 -g 1000 /own && install -d -m 0755 /foreign',
    );
    const env = { MONGO_PASSWORD_FILE: '/tmp/backup-pw' };
    const own = await backup.exec(['backup', '--once'], {
      ...unprivileged,
      env: { ...env, BACKUP_DIR: '/own' },
    });
    expect(own.exitCode, own.output).toBe(0);
    const [archive] = (await files('/own')).filter((name) => name.startsWith('onward-'));
    expect((await run(`stat -c '%a %u' /own /own/${archive}`)).stdout.trim().split('\n')).toEqual([
      '700 1000',
      '600 1000',
    ]);

    const foreign = await backup.exec(['backup', '--once'], {
      ...unprivileged,
      env: { ...env, BACKUP_DIR: '/foreign' },
    });
    expect(foreign.exitCode).not.toBe(0);
    expect(foreign.output).toContain('docker compose run --rm backup-permissions');
    expect(await files('/foreign')).toEqual([]);
  });

  it('příprava složky (TS45): předá jen jednoodkazové záznamy zálohy v důvěryhodné složce, jinak nic nezmění', async () => {
    const prepare = (dir, env = {}) =>
      backup.exec(['sh', '/prepare-dir.sh', '1000:1000', dir], { env });
    const owners = async (...paths) =>
      (await run(`stat -c '%u %a %n' ${paths.join(' ')}`)).stdout.trim().split('\n');
    await run(
      'mkdir /outside && echo secret >/outside/secret && ' +
        'for d in ok hard name link sub shared foreign mount; do install -d -m 0755 /prep/$d; done',
    );

    // Čerstvá / starší složka roota: záznamy a složka přejdou na uživatele, cizí soubor mimo ne.
    await run(
      'cd /prep/ok && touch onward-a.archive.gz onward-b.archive.gz.age .partial-onward-x .last-success',
    );
    const ok = await prepare('/prep/ok');
    expect(ok.exitCode, ok.output).toBe(0);
    expect(
      await owners('/prep/ok', '/prep/ok/.last-success', '/prep/ok/onward-a.archive.gz'),
    ).toEqual([
      '1000 700 /prep/ok',
      '1000 644 /prep/ok/.last-success',
      '1000 644 /prep/ok/onward-a.archive.gz',
    ]);
    expect(await owners('/outside/secret')).toEqual(['0 644 /outside/secret']);

    // Hardlink na cizí soubor, cizí jméno, symlink, podsložka, nedůvěryhodná složka, vnořený mount:
    // chyba a nulová změna (ani platný záznam vedle nich se nepředá).
    await run(
      'cd /prep/hard && touch onward-a.archive.gz && ln /outside/secret onward-link.archive.gz',
    );
    await run('cd /prep/name && touch onward-a.archive.gz notes.txt');
    await run(
      'cd /prep/link && touch onward-a.archive.gz && ln -s /outside/secret onward-s.archive.gz',
    );
    await run('cd /prep/sub && touch onward-a.archive.gz && mkdir onward-d.archive.gz');
    await run('cd /prep/shared && touch onward-a.archive.gz && chmod 0775 /prep/shared');
    await run('install -d -o 1234 -m 0755 /prep/other && touch /prep/other/onward-a.archive.gz');
    await run('cd /prep/mount && touch onward-a.archive.gz');
    await run('echo "1 2 0:3 / /prep/mount/onward-a.archive.gz rw - tmpfs tmpfs rw" >/mountinfo');
    for (const dir of ['hard', 'name', 'link', 'sub', 'shared', 'other', 'mount']) {
      const refused = await prepare(`/prep/${dir}`, { PREPARE_DIR_MOUNTINFO: '/mountinfo' });
      expect(refused.exitCode, dir).not.toBe(0);
      expect(refused.output, dir).toContain('nothing changed');
      expect(await owners(`/prep/${dir}/onward-a.archive.gz`), dir).toEqual([
        `0 644 /prep/${dir}/onward-a.archive.gz`,
      ]);
    }
    expect(await owners('/outside/secret')).toEqual(['0 644 /outside/secret']);
    expect((await owners('/prep/hard', '/prep/name')).every((line) => line.startsWith('0 '))).toBe(
      true,
    );

    // Složka už patří uživateli: nic se nemění ani u souborů roota a cizích souborů.
    await run(
      'install -d -o 1000 -m 0700 /prep/own && touch /prep/own/onward-r.archive.gz /prep/own/foreign',
    );
    const own = await prepare('/prep/own');
    expect(own.exitCode, own.output).toBe(0);
    expect(await owners('/prep/own/onward-r.archive.gz', '/prep/own/foreign')).toEqual([
      '0 644 /prep/own/onward-r.archive.gz',
      '0 644 /prep/own/foreign',
    ]);
  });

  it('kandidát je nová databáze s ověřenými daty a bez přenesených přihlášení', async () => {
    const name = candidate('candidate');
    const before = await fingerprint(sourceName());
    const result = await restore(
      `--credentials-from ${live} --to-db ${name} /plain/${plainArchive}`,
    );
    expect(result.exitCode, result.output).toBe(0);
    expect(result.stdout.trim()).toBe(name);
    expect(await fingerprint(sourceName())).toEqual(before);

    const db = ctx.mongo.client.db(name);
    const collections = (await db.listCollections().toArray()).map((entry) => entry.name);
    expect(collections).toContain('ts40_notes');
    expect(collections.filter((entry) => /^restore_/.test(entry))).toEqual([]);
    expect(await db.collection('ts40_notes').countDocuments()).toBe(3);
    expect(await db.collection('sessions').countDocuments()).toBe(0);
    const users = Object.fromEntries(
      (await db.collection('users').find({}).toArray()).map((entry) => [entry._id, entry]),
    );
    expect(users[ids.kept]).toMatchObject({ passwordHash: liveHash, legacySessionsDisabled: true });
    for (const key of ['moved', 'unknown']) {
      expect(users[ids[key]]).toMatchObject({ legacySessionsDisabled: true });
      expect(users[ids[key]]).not.toHaveProperty('passwordHash');
    }
    // Hash z archivu se nikde neobjevil.
    expect(JSON.stringify(Object.values(users))).not.toContain(archiveHash);
  });

  it('bez --credentials-from se nedědí žádná hesla a bez --to-db vznikne jedinečný kandidát', async () => {
    const first = await restore(`/plain/${plainArchive}`);
    const second = await restore(`/plain/${plainArchive}`);
    expect(first.exitCode, first.output).toBe(0);
    expect(second.exitCode, second.output).toBe(0);
    const names = [first.stdout.trim(), second.stdout.trim()];
    created.push(...names);
    expect(new Set(names).size).toBe(2);
    for (const name of names) {
      expect(name).toMatch(new RegExp(`^onward_restore_\\d{8}T\\d{6}Z_[0-9a-f]{6}$`));
      const users = await ctx.mongo.client.db(name).collection('users').find({}).toArray();
      expect(users.length).toBeGreaterThanOrEqual(3);
      for (const entry of users) expect(entry).not.toHaveProperty('passwordHash');
    }
  });

  it('existující databáze (ostrá, předchozí i cizí) se nikdy nepřepíše', async () => {
    const occupied = candidate('occupied');
    await ctx.mongo.client.db(occupied).collection('keep').insertOne({ _id: 'zivá data' });
    const refused = await restore(`--to-db ${occupied} /plain/${plainArchive}`);
    expect(refused.exitCode).not.toBe(0);
    expect(refused.stderr).toContain('already exists');
    const active = await restore(`--to-db ${sourceName()} /plain/${plainArchive}`);
    expect(active.exitCode).toBe(2);
    expect(active.stderr).toContain('active database');
    expect(await ctx.mongo.client.db(occupied).collection('keep').findOne()).toEqual({
      _id: 'zivá data',
    });
    const emptyActive = candidate('empty_active');
    const uninitialized = await run(
      `restore --from-db ${sourceName()} --to-db ${emptyActive} /plain/${plainArchive}`,
      {
        ...asRoot,
        MONGO_URL: `mongodb://backup@localhost:27017/${emptyActive}?directConnection=true&authSource=admin`,
      },
    );
    expect(uninitialized.exitCode).toBe(2);
    expect(uninitialized.stderr).toContain('active database');
    expect(await databases()).not.toContain(emptyActive);

    // Zdroj hesel musí existovat, jinak se nic nevytvoří.
    const absent = candidate('absent');
    const noSource = await restore(
      `--credentials-from ${candidate('missing')} --to-db ${absent} /plain/${plainArchive}`,
    );
    expect(noSource.exitCode).not.toBe(0);
    expect(noSource.stderr).toContain('no users collection');
    expect(await databases()).not.toContain(absent);
    const sameAsCandidate = await restore(
      `--credentials-from ${absent} --to-db ${absent} /plain/${plainArchive}`,
    );
    expect(sameAsCandidate.exitCode).toBe(2);
    const badName = await restore(`--to-db 'a.b' /plain/${plainArchive}`);
    expect(badName.exitCode).toBe(2);
  });

  it('neúplný proud změní jen vlastní kandidát: nic se nepřepíše ani nepřidá', async () => {
    const currentUser = new Client(ctx.app);
    const email = `${uuid()}@test.cz`;
    await currentUser.post('/api/auth/register', { email, password: 'ucet-po-porizeni-zalohy' });
    const { id } = await currentUser.createProject('Vznikl po záloze');
    const name = candidate('truncated');
    const before = await fingerprint(sourceName());
    const liveBefore = await fingerprint(live);
    const size = Number((await run(`stat -c %s /plain/${plainArchive}`)).stdout);

    for (const cut of [Math.floor(size / 2), size - 8, 0]) {
      const truncated = await restore(
        `--credentials-from ${live} --to-db ${name} - < <(head -c ${cut} /plain/${plainArchive})`,
      );
      expect(truncated.exitCode, `cut ${cut}: ${truncated.output}`).not.toBe(0);
      expect(truncated.stderr).toContain('FAILED');
      expect(await databases()).not.toContain(name);
    }
    expect(await fingerprint(sourceName())).toEqual(before);
    expect(await fingerprint(live)).toEqual(liveBefore);
    expect((await currentUser.project(id)).project.name).toBe('Vznikl po záloze');

    // Soubor, který neexistuje nebo mu chybí klíč, skončí dřív, než kandidát vznikne.
    const missing = await restore(`--to-db ${name} /plain/neni.archive.gz`);
    expect(missing.exitCode).toBe(2);
    expect(await databases()).not.toContain(name);
  });
});

describe('konzistentní snímek za provozu (TS43)', () => {
  /** Účet se dvěma projekty; úkoly z prvního se pak přesouvají tam a zpět. */
  async function seed() {
    const client = await ctx.signUp();
    const there = await client.createProject('Tam');
    const back = await client.createProject('Zpět');
    const tasks = [];
    for (let i = 0; i < 6; i++) tasks.push(await client.createTask(there.sectionId, `Úkol ${i}`));
    const { user } = (await client.get('/api/auth/me')).data;
    return { client, user, sections: [there.sectionId, back.sectionId], tasks };
  }

  /**
   * Přesuny úkolů mezi projekty s potvrzením příkazu (`idempotency-key`), dokud `stop()` nevrátí
   * true. Každý přesun zapíše v jedné transakci úkol, oba projekty, operaci, potvrzení i kvóty.
   * Pauza 100 ms drží přesuny pod limitem změn na účet (`USER_RATE_LIMIT`), a přesto jich během
   * jednoho čtení zálohy (spuštění mongosh, mongodump, mongosh) proběhne několik.
   * @returns {Promise<number>} počet přesunů
   */
  async function moveUntil({ client, sections, tasks }, stop) {
    const place = new Map(tasks.map((id) => [id, 0]));
    let moves = 0;
    while (!stop()) {
      const id = tasks[moves % tasks.length];
      place.set(id, 1 - place.get(id));
      const res = await client.app.inject({
        method: 'POST',
        url: `/api/tasks/${id}/move`,
        payload: { sectionId: sections[place.get(id)], parentId: null },
        headers: { cookie: client.cookie, 'idempotency-key': `${Date.now()}:${uuid()}` },
      });
      if (res.statusCode !== 200) throw new Error(res.body);
      moves++;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return moves;
  }

  it('archiv čtený během zápisů se zahodí; bez klidného okamžiku záloha selže', async () => {
    await run('rm -rf /backup/* /backup/.[!.]*');
    const data = await seed();
    let stop = false;
    const mover = moveUntil(data, () => stop);
    let failed;
    try {
      failed = await run('backup --once', {
        BACKUP_SNAPSHOT_ATTEMPTS: '2',
        BACKUP_SNAPSHOT_RETRY_DELAY: '0',
      });
    } finally {
      stop = true;
    }
    expect(await mover).toBeGreaterThan(0);
    expect(failed.exitCode).not.toBe(0);
    expect(failed.stderr).toContain('database changed during dump');
    expect(failed.stderr).toContain('no consistent snapshot');
    expect(failed.stderr).toContain('FAILED');
    // Žádný archiv ani rozpracovaný soubor, žádná značka úspěchu.
    expect(await files()).toEqual([]);

    const invalid = await run('backup --once', { BACKUP_SNAPSHOT_ATTEMPTS: '0' });
    expect(invalid.exitCode).toBe(2);
    expect(invalid.stderr).toContain('BACKUP_SNAPSHOT_ATTEMPTS');
  }, 60_000);

  it('po souběžných přesunech obnova odpovídá jednomu okamžiku: vazby, kvóty i potvrzení', async () => {
    await run('rm -rf /backup/* /backup/.[!.]*');
    const data = await seed();
    let stop = false;
    const mover = moveUntil(data, () => stop);
    // Přesuny běží 5 s: první čtení se s nimi potká, další pokus (za 10 s) už ne.
    const timer = setTimeout(() => {
      stop = true;
    }, 5_000);
    let once;
    try {
      once = await run('backup --once', { BACKUP_SNAPSHOT_RETRY_DELAY: '10' });
    } finally {
      clearTimeout(timer);
      stop = true;
    }
    const moves = await mover;
    expect(moves).toBeGreaterThan(0);
    expect(once.exitCode, once.output).toBe(0);
    expect(once.stderr).toContain('database changed during dump');

    const [archive] = (await files()).filter((name) => name.startsWith('onward-'));
    const target = `${ctx.mongo.db.databaseName}_ts43`;
    const restored = await run(`restore --to-db ${target} /backup/${archive}`, asRoot);
    expect(restored.exitCode, restored.output).toBe(0);
    const live = ctx.mongo.db;
    const copy = ctx.mongo.client.db(target);
    try {
      const ownerId = data.user.id;
      const places = (db) =>
        db
          .collection('tasks')
          .find({ ownerId }, { projection: { projectId: 1, sectionId: 1, parentId: 1, rank: 1 } })
          .sort({ _id: 1 })
          .toArray();
      // Přesuny skončily před platným čtením: obnovený stav je stav po posledním přesunu.
      const tasks = await places(copy);
      expect(tasks).toEqual(await places(live));
      // Vazby: každý úkol leží v existujícím oddílu svého projektu.
      const sections = await copy.collection('sections').find({ ownerId }).toArray();
      const projectOf = new Map(sections.map((section) => [section._id, section.projectId]));
      for (const task of tasks) expect(projectOf.get(task.sectionId)).toBe(task.projectId);
      // Kvóty: počítadla účtu odpovídají obnoveným datům (úkoly, operace, potvrzení).
      const user = await copy.collection('users').findOne({ _id: ownerId });
      expect(user.usage).toEqual(await measureUsage(copy, ownerId));
      // Potvrzení: jedno na přesun; poslední operace má číslo z čítače účtu a své potvrzení.
      const receipts = await copy.collection('commandReceipts').find({ ownerId }).toArray();
      expect(receipts).toHaveLength(moves);
      const [latest] = await copy
        .collection('ops')
        .find({ ownerId })
        .sort({ seq: -1 })
        .limit(1)
        .toArray();
      expect(latest.seq).toBe(user.opSeq);
      expect(receipts.some((receipt) => receipt.opId === latest._id)).toBe(true);
    } finally {
      await copy.dropDatabase();
    }
  }, 90_000);
});
