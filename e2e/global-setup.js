import { hash } from '@node-rs/argon2';
import { MongoClient } from 'mongodb';
import { readMongoUrl } from '../apps/api/src/config.js';

export const E2E_USER = { email: 'e2e@onward.local', password: 'onward-e2e' };

/** Vyprázdní testovací databázi (indexy zůstanou) a založí testovací účet. */
export default async function globalSetup() {
  // TS8: uživatel `onward`, heslo ze secrets/mongo_api_password (jako u API).
  const client = await new MongoClient(
    readMongoUrl({
      MONGO_URL:
        'mongodb://onward@localhost:27017/onward_e2e?directConnection=true&authSource=admin',
    }),
  ).connect();
  try {
    const db = client.db();
    const collections = [
      'users',
      'sessions',
      'projects',
      'sections',
      'tasks',
      'ops',
      'opChunks',
      'commandReceipts',
    ];
    for (const name of collections) {
      await db.collection(name).deleteMany({});
    }
    await db.collection('users').insertOne({
      _id: crypto.randomUUID(),
      email: E2E_USER.email,
      passwordHash: await hash(E2E_USER.password),
      opSeq: 0,
      createdAt: new Date(),
      // F1: scénáře pokrývají i placené funkce (živá synchronizace, Nadcházející na 30 dní).
      plan: 'paid',
      planUntil: null,
      trialUntil: null,
    });
  } finally {
    await client.close();
  }
}
