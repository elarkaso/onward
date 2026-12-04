import { hash } from '@node-rs/argon2';
import { MongoClient } from 'mongodb';

export const E2E_USER = { email: 'e2e@onward.local', password: 'onward-e2e' };

/** Vyprázdní testovací databázi (indexy zůstanou) a založí testovací účet. */
export default async function globalSetup() {
  const client = await new MongoClient(
    'mongodb://localhost:27017/onward_e2e?directConnection=true',
  ).connect();
  try {
    const db = client.db();
    for (const name of ['users', 'projects', 'sections', 'tasks', 'ops']) {
      await db.collection(name).deleteMany({});
    }
    await db.collection('users').insertOne({
      _id: crypto.randomUUID(),
      email: E2E_USER.email,
      passwordHash: await hash(E2E_USER.password),
      opSeq: 0,
      createdAt: new Date(),
    });
  } finally {
    await client.close();
  }
}
