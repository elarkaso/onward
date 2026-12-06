/* global connect, print */
// Běží v mongosh s vypnutým API. Hash z archivu nesmí nikdy do živé kolekce users.
const { readFileSync } = require('node:fs');
const {
  RESTORE_SERVER_URL,
  RESTORE_TARGET_DB,
  RESTORE_STAGING_USERS,
  MONGO_RESTORE_PASSWORD_FILE,
} = process.env;
const url = MONGO_RESTORE_PASSWORD_FILE
  ? RESTORE_SERVER_URL.replace(/^(mongodb(?:\+srv)?:\/\/[^:@/?]+)@/, (_, user) => {
      const password = readFileSync(MONGO_RESTORE_PASSWORD_FILE, 'utf8').replace(/\n+$/, '');
      return `${user}:${encodeURIComponent(password)}@`;
    })
  : RESTORE_SERVER_URL;
const target = connect(url).getSiblingDB(RESTORE_TARGET_DB);
const staged = target.getCollection(RESTORE_STAGING_USERS);

if (process.env.RESTORE_CLEANUP) {
  staged.drop();
} else {
  if (!target.getCollectionInfos({ name: RESTORE_STAGING_USERS }).length) {
    throw new Error('restore: archive does not contain a users collection');
  }
  target.getCollection('sessions').deleteMany({});
  const users = target.getCollection('users');
  const saved = staged.find({}, { _id: 1, email: 1 }).sort({ _id: 1 });
  let reset = 0;
  while (saved.hasNext()) {
    const { _id, email } = saved.next();
    const current = users.findOne({ _id, email }, { passwordHash: 1 });
    const legacySessionsDisabled = true;
    if (current?.passwordHash) {
      staged.updateOne(
        { _id },
        { $set: { passwordHash: current.passwordHash, legacySessionsDisabled } },
      );
    } else {
      staged.updateOne({ _id }, { $unset: { passwordHash: '' }, $set: { legacySessionsDisabled } });
      reset++;
    }
  }
  staged.renameCollection('users', true);
  print(`restore: credentials need an administrator reset for ${reset} account(s)`);
}
