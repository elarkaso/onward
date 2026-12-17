import { MongoClient, MongoOperationTimeoutError } from 'mongodb';

/** Mongo: `MaxTimeMSExpired`. */
const MAX_TIME_MS_EXPIRED = 50;

/**
 * TS47: časový limit databáze pro čtení na žádost uživatele (projekt, CSV, souhrny, pohledy,
 * hledání). Běží na serveru MongoDB a platí i pro `getMore` kurzoru, takže jeden účet nezdrží
 * databázi (a s ní jedinou instanci API) drahým dotazem. Do transakcí (příkazy) se nedává:
 * MongoDB v nich `maxTimeMS` u jednotlivých operací nepovoluje.
 */
const READ_TIMEOUT_MS = 5_000;
/** Volby pro `find`, `aggregate` a `countDocuments`. */
export const READ_OPTIONS = Object.freeze({ maxTimeMS: READ_TIMEOUT_MS });

/**
 * TS47: krycí index pro počty úkolů v souhrnech projektů (`taskStatsCursor`): všechna pole, která
 * agregace čte (`ownerId`, `projectId`, `sectionId` v `$match`, `parentId`, `done`, `due` ve
 * `$group`). Dotaz ho vynucuje (`hint`), protože plánovač by jinak mohl zvolit index bez
 * těchto polí a číst celé úkoly i s poznámkami.
 */
export const TASK_SUMMARY_INDEX = Object.freeze({
  ownerId: 1,
  projectId: 1,
  sectionId: 1,
  parentId: 1,
  done: 1,
  due: 1,
});

/**
 * TS47: je chyba vypršením `maxTimeMS` (nebo časového limitu operace v ovladači)?
 * @param {unknown} error
 */
export function isQueryTimeout(error) {
  if (error instanceof MongoOperationTimeoutError) return true;
  const { code, codeName } = /** @type {{ code?: unknown, codeName?: unknown }} */ (error ?? {});
  return code === MAX_TIME_MS_EXPIRED || codeName === 'MaxTimeMSExpired';
}

/**
 * Připojí se k MongoDB. Název databáze se bere z URL (`…/onward?…`).
 * @param {string} url
 */
export async function connectMongo(url) {
  const client = new MongoClient(url);
  await client.connect();
  return { client, db: client.db() };
}

/**
 * Indexy z architektury (kap. 3.2). `createIndexes` je idempotentní,
 * takže se volá při každém startu API (po migracích dat, `migrations.js`).
 * @param {import('mongodb').Db} db
 */
export async function ensureIndexes(db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('projects').createIndex({ ownerId: 1, status: 1, rank: 1 }),
    db.collection('sections').createIndex({ ownerId: 1, projectId: 1, rank: 1 }),
    db.collection('tasks').createIndex({ ownerId: 1, projectId: 1 }),
    // TS47: souhrny projektů čtou počty jen z indexu (`projectSummaries`, bez fáze FETCH).
    db.collection('tasks').createIndex(TASK_SUMMARY_INDEX),
    // N4: pohledy „Dnes“ a „Nadcházející“ (otevřené úkoly podle termínu).
    db.collection('tasks').createIndex({ ownerId: 1, done: 1, due: 1 }),
    // F3: pohled štítku (otevřené úkoly se štítkem), seznam štítků účtu (`distinct`) a načtení
    // úkolů se štítkem pro přejmenování a smazání (pole `labels` je pole: multikey index).
    db.collection('tasks').createIndex({ ownerId: 1, labels: 1, done: 1 }),
    // `n/m` a předci v pohledech a výsledcích hledání.
    db.collection('tasks').createIndex({ ownerId: 1, parentId: 1 }),
    // TS14: sourozenci (úkoly nejvyšší úrovně oddílu i děti úkolu) a úkoly oddílu bez celého
    // projektu.
    db.collection('tasks').createIndex({ ownerId: 1, sectionId: 1, parentId: 1 }),
    // TS26: export čte účet v deterministickém pořadí přímo z indexu.
    ...['projects', 'sections', 'tasks'].map((name) =>
      db.collection(name).createIndex({ ownerId: 1, rank: 1, _id: 1 }),
    ),
    // TS34: řádková záloha čte nejvýš jeden projekt z jednotlivých kurzorů.
    ...['sections', 'tasks'].map((name) =>
      db.collection(name).createIndex({ ownerId: 1, projectId: 1, rank: 1, _id: 1 }),
    ),
    db.collection('ops').createIndex({ ownerId: 1, seq: -1 }),
    // N6: seznam koše (smazání vlastníka od nejnovějšího).
    db.collection('ops').createIndex({ ownerId: 1, type: 1, at: -1 }),
    // N6: úklid operací podle `expiresAt` (smazání 30 dní kvůli koši, ostatní 24 h).
    db.collection('ops').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // TS13: části velkých před-obrazů vyprší samy (o hodinu později než jejich operace).
    db.collection('opChunks').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // TS46: zadržená data účtu se měří i z částí, jejichž operace už vypršela.
    db.collection('opChunks').createIndex({ ownerId: 1 }),
    db.collection('commandReceipts').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('commandReceipts').createIndex({ ownerId: 1 }),
    // TS7: přihlášení uživatele (seznam zařízení, odhlášení ostatních) a jejich vypršení.
    db.collection('sessions').createIndex({ userId: 1, lastSeenAt: -1 }),
    db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // TS48: strop přihlášení na účet vyřazuje od nejstaršího (`createdAt`, `_id` jako pevný tiebreak).
    db.collection('sessions').createIndex({ userId: 1, createdAt: -1, _id: -1 }),
    // N18: výstupní fronta změn pro více instancí API (doručuje se hned, TTL jen uklízí).
    db.collection('changeEvents').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // TS52: smazání účtu odstraní události vlastníka z indexu, ne průchodem celé kolekce.
    db.collection('changeEvents').createIndex({ ownerId: 1 }),
  ]);
}
