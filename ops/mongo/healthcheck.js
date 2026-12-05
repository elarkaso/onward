// TS8: healthcheck a idempotentní inicializace MongoDB (služba `mongo` v compose.yaml).
//   mongosh --quiet --norc --file /ops/mongo/healthcheck.js
//
// Zdravá = uzel je primární a uživatelé `onward` a `backup` se svými hesly a rolemi existují.
// Hesla jsou Docker secrets v /run/secrets. Rychlá cesta (už inicializováno) jen ověří přihlášení;
// jinak se doplní, co chybí, takže totéž funguje na čerstvém svazku i na svazku z doby bez
// autentizace (data a replica set už jsou, uživatelé ne):
//   1. rs.initiate, pokud replica set ještě neexistuje (jde i bez přihlášení);
//   2. `root` se založí výjimkou pro localhost (platí jen do vzniku prvního uživatele);
//   3. jako `root` se založí / opraví `onward` a `backup` (změna hesla secretu se projeví po restartu).
// Heslo `root` se po vzniku nemění: změna secretu vyžaduje ruční `db.changeUserPassword`.
/* global Mongo, db, rs, print, quit, sleep */ // globální objekty mongosh
const fs = require('fs');

const URI = 'mongodb://localhost:27017/?directConnection=true';
const secret = (name) => fs.readFileSync(`/run/secrets/${name}`, 'utf8').trim();
// Databáze, na které smí `onward` zapisovat. Vývoj přidá `onward_e2e` (compose.dev.yaml).
const appDatabases = (process.env.MONGO_APP_DATABASES || 'onward').split(',');

const users = [
  {
    user: 'onward',
    pwd: secret('mongo_api_password'),
    roles: appDatabases.map((database) => ({ role: 'readWrite', db: database })),
  },
  {
    user: 'backup',
    pwd: secret('mongo_backup_password'),
    roles: [{ role: 'backup', db: 'admin' }],
  },
];

const roleKey = ({ role, db }) => `${db}.${role}`;
const sameRoles = (a, b) =>
  JSON.stringify(a.map(roleKey).sort()) === JSON.stringify(b.map(roleKey).sort());

/** Připojení přihlášené jako `user` (db `admin`), nebo null při špatném jménu / heslu. */
function login(user, pwd) {
  const admin = new Mongo(URI).getDB('admin');
  try {
    admin.auth(user, pwd);
    return admin;
  } catch {
    return null;
  }
}

function fail(message) {
  print(`mongo init: ${message}`);
  quit(1);
}

function isReady({ user, pwd, roles }) {
  const admin = login(user, pwd);
  return Boolean(
    admin &&
    sameRoles(admin.runCommand({ connectionStatus: 1 }).authInfo.authenticatedUserRoles, roles),
  );
}

function waitForPrimary() {
  for (let i = 0; i < 20; i++) {
    if (db.hello().isWritablePrimary) return true;
    sleep(250);
  }
  return false;
}

if (!db.hello().setName) {
  try {
    rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] });
  } catch (error) {
    if (!/already initialized/i.test(error.message)) fail(error.message);
  }
}
if (!waitForPrimary()) fail('replica set has no primary yet');
if (users.every(isReady)) quit(0);

// Výjimka pro localhost: bez uživatelů smí jen první `createUser`; jinak vyhodí chybu, kterou
// ignorujeme (kořen už existuje) a ověří ho přihlášení níž.
try {
  db.getSiblingDB('admin').runCommand({
    createUser: 'root',
    pwd: secret('mongo_root_password'),
    roles: ['root'],
  });
} catch {
  // kořen už existuje
}
const root = login('root', secret('mongo_root_password'));
if (!root) fail('cannot log in as root (does secrets/mongo_root_password match the data volume?)');

for (const { user, pwd, roles } of users) {
  const exists = root.runCommand({ usersInfo: { user, db: 'admin' } }).users.length > 0;
  const result = root.runCommand({ [exists ? 'updateUser' : 'createUser']: user, pwd, roles });
  if (!result.ok) fail(`${user}: ${result.errmsg}`);
  print(`mongo init: user ${user} ${exists ? 'updated' : 'created'}`);
}
quit(0);
