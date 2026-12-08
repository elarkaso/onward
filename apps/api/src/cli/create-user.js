#!/usr/bin/env node
/**
 * Založí účet (nebo změní heslo existujícímu). Hodí se i při `REGISTRATION=closed`
 * a pro obnovu zapomenutého hesla (změna hesla odhlásí všechna zařízení).
 *
 *   npm run user:create -w apps/api -- --email ja@example.cz
 * Heslo zadat bez echa do terminálu, v automatizaci načíst první řádek ze stdin.
 */
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { hash } from '@node-rs/argon2';
import { PASSWORD_MIN_LENGTH, loginSchema } from '@onward/domain';
import { readMongoUrl } from '../config.js';
import { connectMongo, ensureIndexes } from '../db/mongo.js';
import { newAccountPlan } from '../plans.js';
import { isWeakPassword } from '../security/passwords.js';

function usage() {
  console.error(
    `Použití: --email <e-mail>; heslo zadejte na stdin (aspoň ${PASSWORD_MIN_LENGTH} znaků).`,
  );
  process.exit(1);
}

function readEmail() {
  try {
    return parseArgs({ options: { email: { type: 'string' } } }).values.email ?? usage();
  } catch {
    // Chybové hlášky parseArgs mohou obsahovat hodnotu neznámého argumentu.
    usage();
  }
}

async function readPassword() {
  const terminal = process.stdin.isTTY;
  // Bez výstupu readline nepřekresluje zadání; při close také vrátí terminál z raw režimu.
  const input = createInterface({ input: process.stdin, terminal, crlfDelay: Infinity });
  input.once('SIGINT', () => input.close());
  try {
    if (terminal) process.stderr.write('Heslo: ');
    for await (const password of input) return password;
    return '';
  } finally {
    input.close();
    if (terminal) process.stderr.write('\n');
  }
}

const emailInput = readEmail();
const parsed = loginSchema.safeParse({ email: emailInput, password: await readPassword() });
if (!parsed.success || parsed.data.password.length < PASSWORD_MIN_LENGTH) usage();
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
  const now = new Date();
  const { value: user, lastErrorObject } = await users.findOneAndUpdate(
    { email },
    {
      $set: { passwordHash },
      $inc: { credentialVersion: 1 },
      // F1: nový účet má tarif free se zkušební dobou placeného tarifu (existující se nemění).
      $setOnInsert: {
        _id: randomUUID(),
        email,
        opSeq: 0,
        createdAt: now,
        ...newAccountPlan(now),
      },
    },
    { upsert: true, returnDocument: 'after', includeResultMetadata: true },
  );
  if (lastErrorObject?.updatedExisting) {
    // Verze už neplatí; úklid nesmí smazat přihlášení novým heslem po tomto resetu.
    await mongo.db.collection('sessions').deleteMany({
      userId: user._id,
      $or: [{ credentialVersion: { $lt: user.credentialVersion } }, { credentialVersion: null }],
    });
  }
  console.log(
    lastErrorObject?.updatedExisting ? `Heslo účtu ${email} změněno.` : `Účet ${email} založen.`,
  );
} finally {
  await mongo.client.close();
}
