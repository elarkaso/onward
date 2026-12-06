/* global connect, print */
// Běží v mongosh bez API (`RESTORE_MODE` = prepare | finalize | cleanup). Kandidát je nová
// databáze: hash z archivu nesmí nikdy do žádné kolekce users a nic existujícího se nepřepisuje.
const { readFileSync } = require('node:fs');
const {
  RESTORE_MODE,
  RESTORE_SERVER_URL,
  RESTORE_TARGET_DB,
  RESTORE_STAGING_USERS,
  RESTORE_TOKEN,
  RESTORE_CREDENTIALS_DB,
  MONGO_RESTORE_PASSWORD_FILE,
} = process.env;
const MARKER = 'restore_candidate';

const url = MONGO_RESTORE_PASSWORD_FILE
  ? RESTORE_SERVER_URL.replace(/^(mongodb(?:\+srv)?:\/\/[^:@/?]+)@/, (_, user) => {
      const password = readFileSync(MONGO_RESTORE_PASSWORD_FILE, 'utf8').replace(/\n+$/, '');
      return `${user}:${encodeURIComponent(password)}@`;
    })
  : RESTORE_SERVER_URL;
const connection = connect(url);
const target = connection.getSiblingDB(RESTORE_TARGET_DB);
const marker = target.getCollection(MARKER);
const owned = () =>
  target.getCollectionInfos({ name: MARKER }).length > 0 &&
  marker.countDocuments({ _id: RESTORE_TOKEN }) === 1;

if (RESTORE_MODE === 'cleanup') {
  // Jen kandidát označený tímto během; jinak se nedotkne ničeho.
  if (owned()) target.dropDatabase();
} else if (RESTORE_MODE === 'prepare') {
  if (target.getCollectionInfos({}).length) {
    throw new Error(
      `restore: database ${RESTORE_TARGET_DB} already exists; --to-db needs a new database`,
    );
  }
  if (RESTORE_CREDENTIALS_DB) {
    const source = connection.getSiblingDB(RESTORE_CREDENTIALS_DB);
    if (!source.getCollectionInfos({ name: 'users' }).length) {
      throw new Error(
        `restore: --credentials-from ${RESTORE_CREDENTIALS_DB} has no users collection`,
      );
    }
  }
  // createCollection selže, když kandidát mezitím vznikl jiným během: jeho vlastníkem není nikdo z nás.
  target.createCollection(MARKER);
  marker.insertOne({ _id: RESTORE_TOKEN });
} else if (RESTORE_MODE === 'finalize') {
  if (!owned()) throw new Error('restore: candidate database lost its marker');
  const staged = target.getCollection(RESTORE_STAGING_USERS);
  if (!target.getCollectionInfos({ name: RESTORE_STAGING_USERS }).length) {
    throw new Error('restore: archive does not contain a users collection');
  }
  const current = RESTORE_CREDENTIALS_DB
    ? connection.getSiblingDB(RESTORE_CREDENTIALS_DB).getCollection('users')
    : null;
  const saved = staged.find({}, { _id: 1, email: 1 }).sort({ _id: 1 });
  let reset = 0;
  while (saved.hasNext()) {
    const { _id, email } = saved.next();
    const kept = current ? current.findOne({ _id, email }, { passwordHash: 1 }) : null;
    const legacySessionsDisabled = true;
    if (kept?.passwordHash) {
      staged.updateOne(
        { _id },
        { $set: { passwordHash: kept.passwordHash, legacySessionsDisabled } },
      );
    } else {
      staged.updateOne({ _id }, { $unset: { passwordHash: '' }, $set: { legacySessionsDisabled } });
      reset++;
    }
  }
  staged.renameCollection('users');

  // Ověření celého kandidáta, než se označí za hotového.
  for (const { name } of target.getCollectionInfos({ type: 'collection' })) {
    if (name === MARKER) continue;
    const result = target.runCommand({ validate: name });
    if (!result.ok || !result.valid) {
      throw new Error(`restore: collection ${name} failed validation`);
    }
  }
  marker.drop();
  print(`restore: credentials need an administrator reset for ${reset} account(s)`);
} else {
  throw new Error(`restore: unknown RESTORE_MODE ${RESTORE_MODE}`);
}
