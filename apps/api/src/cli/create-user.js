#!/usr/bin/env node
/**
 * Založí účet (nebo změní heslo existujícímu). Registrace v UI v MVP není.
 *
 *   npm run user:create -w apps/api -- --email ja@example.cz --password 'tajné-heslo'
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { hash } from '@node-rs/argon2';
import { loginSchema } from '@onward/domain';
import { connectMongo, ensureIndexes } from '../db/mongo.js';

const { values } = parseArgs({
  options: { email: { type: 'string' }, password: { type: 'string' } },
});
const parsed = loginSchema.safeParse(values);
if (!parsed.success || parsed.data.password.length < 8) {
  console.error('Použití: --email <e-mail> --password <heslo, aspoň 8 znaků>');
  process.exit(1);
}
const { email, password } = parsed.data;

const mongo = await connectMongo(
  process.env.MONGO_URL ?? 'mongodb://localhost:27017/onward?directConnection=true',
);
try {
  await ensureIndexes(mongo.db);
  const passwordHash = await hash(password); // argon2id s bezpečnými výchozími parametry
  const result = await mongo.db.collection('users').updateOne(
    { email },
    {
      $set: { passwordHash },
      $setOnInsert: { _id: randomUUID(), email, opSeq: 0, createdAt: new Date() },
    },
    { upsert: true },
  );
  console.log(result.upsertedCount ? `Účet ${email} založen.` : `Heslo účtu ${email} změněno.`);
} finally {
  await mongo.client.close();
}
