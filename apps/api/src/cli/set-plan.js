#!/usr/bin/env node
/**
 * F1: tarif účtu, dokud nebude platební brána. Bez `--plan` jen vypíše současný tarif.
 *
 *   npm run user:plan -w apps/api -- --email ja@example.cz
 *   npm run user:plan -w apps/api -- --email ja@example.cz --plan paid
 *   npm run user:plan -w apps/api -- --email ja@example.cz --plan paid --until 2027-01-31
 *   npm run user:plan -w apps/api -- --email ja@example.cz --plan free
 *   docker compose exec api node apps/api/src/cli/set-plan.js --email … --plan paid   # v produkci
 *
 * `--until` = poslední den placeného tarifu (UTC); potom účet sám přejde na free. Nastavení tarifu
 * ukončí zkušební dobu. Platí hned: další požadavek účtu už má nové kvóty a funkce, živé spojení
 * účtu bez placeného tarifu API zavře při nejbližší kontrole. Data se při přechodu nemažou.
 */
import { parseArgs } from 'node:util';
import { readMongoUrl } from '../config.js';
import { connectMongo } from '../db/mongo.js';
import { PLAN_IDS, planSummary } from '../plans.js';

/** @returns {never} */
function usage() {
  console.error(
    `Použití: --email <e-mail> [--plan ${PLAN_IDS.join('|')}] [--until RRRR-MM-DD (jen paid)]`,
  );
  process.exit(1);
}

function readArgs() {
  try {
    return parseArgs({
      options: {
        email: { type: 'string' },
        plan: { type: 'string' },
        until: { type: 'string' },
      },
    }).values;
  } catch {
    // Chybové hlášky parseArgs mohou obsahovat hodnotu neznámého argumentu.
    return usage();
  }
}

/** Poslední den placeného tarifu → okamžik konce (začátek následujícího dne UTC). */
function readUntil(value) {
  if (value === undefined) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value) usage();
  const end = new Date(day + 86_400_000);
  if (end <= new Date()) {
    console.error('Datum konce placeného tarifu už uplynulo.');
    process.exit(1);
  }
  return end;
}

const args = readArgs();
const email = args.email?.trim().toLowerCase();
if (!email) usage();
if (args.plan !== undefined && !PLAN_IDS.includes(/** @type {any} */ (args.plan))) usage();
if (args.until !== undefined && args.plan !== 'paid') usage();
const until = readUntil(args.until);

const describe = (user) => {
  const plan = planSummary(user);
  const label = plan.trial ? 'paid (zkušební doba)' : plan.id;
  return plan.until ? `${label} do ${plan.until}` : label;
};

const mongo = await connectMongo(readMongoUrl());
try {
  const users = mongo.db.collection('users');
  const user = args.plan
    ? await users.findOneAndUpdate(
        { email },
        {
          $set: {
            plan: /** @type {import('../plans.js').PlanId} */ (args.plan),
            planUntil: until,
            trialUntil: null,
          },
        },
        { returnDocument: 'after' },
      )
    : await users.findOne({ email });
  if (!user) {
    console.error(`Účet ${email} neexistuje.`);
    process.exitCode = 1;
  } else {
    console.log(`Tarif účtu ${email}: ${describe(user)}.`);
  }
} finally {
  await mongo.client.close();
}
