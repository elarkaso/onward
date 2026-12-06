#!/usr/bin/env node
/**
 * TS19: ruční běh migrací dat (API je spouští samo při startu).
 *
 *   npm run migrate -w apps/api              # spustí čekající migrace a vypíše stav
 *   npm run migrate -w apps/api -- --status  # jen vypíše stav
 *   docker compose exec api node apps/api/src/cli/migrate.js   # v produkci
 */
import { parseArgs } from 'node:util';
import { readMongoUrl } from '../config.js';
import { migrationStatus, runMigrations } from '../db/migrations.js';
import { connectMongo, ensureIndexes } from '../db/mongo.js';

const { values } = parseArgs({ options: { status: { type: 'boolean', default: false } } });
const log = {
  info: (fields) => console.log(`Migrace ${fields.id} proběhla (${fields.durationMs} ms).`),
  warn: (fields) =>
    console.warn(`Databázi upravila novější verze API, neznámé migrace: ${fields.ids.join(', ')}`),
};

const mongo = await connectMongo(readMongoUrl());
try {
  if (!values.status) {
    const ran = await runMigrations(mongo.db, { log });
    await ensureIndexes(mongo.db);
    if (ran.length === 0) console.log('Žádná čekající migrace.');
  }
  const { applied, pending, unknown } = await migrationStatus(mongo.db);
  for (const { id, appliedAt } of applied) console.log(`  ✓ ${id}  ${appliedAt.toISOString()}`);
  for (const id of pending) console.log(`  … ${id}  čeká`);
  for (const id of unknown) console.log(`  ? ${id}  neznámá (novější verze API)`);
} finally {
  await mongo.client.close();
}
