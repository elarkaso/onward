/* global connect, print, sleep, EJSON */
// TS43: běží v mongosh bez API (`SNAPSHOT_MODE` = mark | check), volá ho backup.sh kolem mongodump.
//
// mongodump čte kolekce jednu po druhé bez společného snímku, zatímco API zapisuje jednu změnu
// transakcí do více kolekcí. Záloha proto platí jen tehdy, když se databáze během čtení nezměnila:
//   mark   vypíše časové razítko oplogu T0, do kterého je vše potvrzené (a tedy vidět pro mongodump)
//   check  vypíše počet zápisů do databáze z MONGO_URL po T0 (SNAPSHOT_SINCE) až do teď
// Nula znamená, že archiv odpovídá stavu v okamžiku T0. Stačí role `backup` (čtení `local.oplog.rs`),
// nic se nezapisuje ani nepozastavuje.
const { readFileSync } = require('node:fs');

const { SNAPSHOT_MODE, SNAPSHOT_SINCE, MONGO_URL, MONGO_PASSWORD_FILE } = process.env;

// Heslo jen ze souboru (jako mongodump přes --config), nikdy z příkazové řádky.
const url = MONGO_PASSWORD_FILE
  ? MONGO_URL.replace(/^(mongodb(?:\+srv)?:\/\/[^:@/?]+)@/, (_, user) => {
      const password = readFileSync(MONGO_PASSWORD_FILE, 'utf8').replace(/\n+$/, '');
      return `${user}:${encodeURIComponent(password)}@`;
    })
  : MONGO_URL;
const db = connect(url);
const oplog = db.getSiblingDB('local').getCollection('oplog.rs');
const VISIBILITY_TIMEOUT_MS = 60_000;

/**
 * Nejbližší záznam oplogu od času clusteru `now` dál. Čas clusteru je aspoň tak velký jako
 * razítko každého už zahájeného zápisu. Čtení oplogu vpřed vrátí záznam teprve tehdy, když
 * jsou potvrzené všechny zápisy s menším razítkem (bez „děr“). Nečinný replica set přidává
 * prázdný záznam každých 10 s, takže čekání skončí i bez zápisů.
 */
function visibleFrom(now) {
  const deadline = Date.now() + VISIBILITY_TIMEOUT_MS;
  for (;;) {
    const [entry] = oplog
      .find({ ts: { $gte: now } }, { ts: 1 })
      .limit(1)
      .toArray();
    if (entry) return entry.ts;
    if (Date.now() > deadline) {
      throw new Error('snapshot: oplog did not reach the current cluster time within 60 s');
    }
    sleep(200);
  }
}

const clusterTime = () => db.adminCommand({ ping: 1 }).$clusterTime.clusterTime;

if (SNAPSHOT_MODE === 'mark') {
  print(`snapshot: ${EJSON.stringify(visibleFrom(clusterTime()))}`);
} else if (SNAPSHOT_MODE === 'check') {
  const since = EJSON.parse(SNAPSHOT_SINCE);
  // Vše, co začalo před koncem mongodump, je potom v oplogu vidět.
  const until = visibleFrom(clusterTime());
  if (
    !oplog
      .find({ ts: { $lte: since } }, { ts: 1 })
      .limit(1)
      .hasNext()
  ) {
    throw new Error('snapshot: oplog no longer reaches the start of the dump');
  }
  const prefix = new RegExp(`^${db.getName().replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}\\.`);
  // Transakce zapisuje jeden záznam `applyOps` (ns `admin.$cmd`) se zápisy do jednotlivých kolekcí.
  const changes = oplog.countDocuments({
    ts: { $gt: since, $lte: until },
    op: { $ne: 'n' },
    $or: [{ ns: prefix }, { 'o.applyOps.ns': prefix }],
  });
  print(`snapshot: ${changes}`);
} else {
  throw new Error(`snapshot: unknown SNAPSHOT_MODE ${SNAPSHOT_MODE}`);
}
