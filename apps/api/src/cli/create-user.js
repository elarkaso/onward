#!/usr/bin/env node
/**
 * Založí účet (nebo změní heslo existujícímu). Hodí se i při `REGISTRATION=closed`
 * a pro obnovu zapomenutého hesla (změna hesla odhlásí všechna zařízení).
 *
 *   npm run user:create -w apps/api -- --email ja@example.cz --password 'tajné-heslo'
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { hash } from '@node-rs/argon2';
import { PASSWORD_MIN_LENGTH, loginSchema } from '@onward/domain';
import { readMongoUrl } from '../config.js';
import { connectMongo, ensureIndexes } from '../db/mongo.js';
import { isWeakPassword } from '../security/passwords.js';

const { values } = parseArgs({
  options: { email: { type: 'string' }, password: { type: 'string' } },
});
const parsed = loginSchema.safeParse(values);
if (!parsed.success || parsed.data.password.length < PASSWORD_MIN_LENGTH) {
  console.error(`Použití: --email <e-mail> --password <heslo, aspoň ${PASSWORD_MIN_LENGTH} znaků>`);
  process.exit(1);
}
const { email, password } = parsed.data;
// TS4: stejné pravidlo jako registrace a změna hesla v aplikaci.
if (isWeakPassword(password, email)) {
  console.error('Heslo patří mezi nejčastější hesla (nebo je to e-mail účtu). Zvolte jiné.');
  process.exit(1);
}

const mongo = await connectMongo(readMongoUrl());
try {
  await ensureIndexes(mongo.db);
  const passwordHash = await hash(password); // argon2id s bezpečnými výchozími parametry
  const users = mongo.db.collection('users');
  const existing = await users.findOne({ email }, { projection: { _id: 1 } });
  await users.updateOne(
    { email },
    {
      $set: { passwordHash },
      // Cookie z doby před TS7 (verze přihlášení `sv`) přestanou platit.
      $inc: { sessionVersion: 1 },
      $setOnInsert: { _id: randomUUID(), email, opSeq: 0, createdAt: new Date() },
    },
    { upsert: true },
  );
  // TS7: nové heslo odhlásí všechna zařízení (záznamy přihlášení).
  if (existing) await mongo.db.collection('sessions').deleteMany({ userId: existing._id });
  console.log(existing ? `Heslo účtu ${email} změněno.` : `Účet ${email} založen.`);
} finally {
  await mongo.client.close();
}
