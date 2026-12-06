import { MongoClient } from 'mongodb';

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
 * takže se volá při každém startu API.
 * @param {import('mongodb').Db} db
 */
export async function ensureIndexes(db) {
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('projects').createIndex({ ownerId: 1, status: 1, rank: 1 }),
    db.collection('sections').createIndex({ ownerId: 1, projectId: 1, rank: 1 }),
    db.collection('tasks').createIndex({ ownerId: 1, projectId: 1 }),
    // N4: pohledy „Dnes“ a „Nadcházející“ (otevřené úkoly podle termínu).
    db.collection('tasks').createIndex({ ownerId: 1, done: 1, due: 1 }),
    // `n/m` a předci v pohledech a výsledcích hledání.
    db.collection('tasks').createIndex({ ownerId: 1, parentId: 1 }),
    // TS14: sourozenci (úkoly nejvyšší úrovně oddílu i děti úkolu) a úkoly oddílu bez celého
    // projektu.
    db.collection('tasks').createIndex({ ownerId: 1, sectionId: 1, parentId: 1 }),
    db.collection('ops').createIndex({ ownerId: 1, seq: -1 }),
    // N6: seznam koše (smazání vlastníka od nejnovějšího).
    db.collection('ops').createIndex({ ownerId: 1, type: 1, at: -1 }),
    // TS13: části velkých před-obrazů vyprší samy (o hodinu později než jejich operace).
    db.collection('opChunks').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // TS7: přihlášení uživatele (seznam zařízení, odhlášení ostatních) a jejich vypršení.
    db.collection('sessions').createIndex({ userId: 1, lastSeenAt: -1 }),
    db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  await migrateOpsTtl(db);
}

/**
 * N6: TTL operací se řídí polem `expiresAt` (smazání 30 dní kvůli koši, ostatní 24 h).
 * Starší verze mazala podle `at` po 24 h; jednorázový převod je idempotentní.
 * @param {import('mongodb').Db} db
 */
async function migrateOpsTtl(db) {
  const ops = db.collection('ops');
  const indexes = await ops.indexes().catch(() => []);
  if (indexes.some((index) => index.name === 'at_1')) await ops.dropIndex('at_1');
  // Operace bez `expiresAt` (z doby před N6) vyprší jako dřív, 24 h po vzniku.
  await ops.updateMany({ expiresAt: { $exists: false } }, [
    { $set: { expiresAt: { $add: ['$at', 86_400_000] } } },
  ]);
  await ops.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}
