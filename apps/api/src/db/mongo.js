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
    db.collection('ops').createIndex({ ownerId: 1, seq: -1 }),
    // Operace pro „Zpět“ se samy smažou po 24 hodinách.
    db.collection('ops').createIndex({ at: 1 }, { expireAfterSeconds: 86_400 }),
  ]);
}
