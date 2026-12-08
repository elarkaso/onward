import { DELETE_OP_TYPES } from '@onward/domain';
import { trashSummary } from './op-before.js';
import { backfillRetention, stripPurgedSummaries } from './retention.js';

/**
 * TS19: migrace dat s evidencí. Každá migrace má trvalé `id` a v kolekci `migrations` po ní
 * zůstane záznam `{ _id: id, appliedAt, durationMs }`; podruhé se nespustí. Pořadí je pořadí
 * v seznamu, nové migrace patří na konec a jejich `id` se už nikdy nemění.
 *
 * Migrace musí být idempotentní: když proces spadne mezi `up` a zápisem záznamu (nebo když
 * migraci souběžně spustí API i CLI), proběhne znovu a nic nerozbije. Proto se neblokuje zámkem.
 *
 * Běží při startu API před vytvořením indexů a před `listen` (server.js; API běží v jedné
 * instanci), ručně `npm run migrate -w apps/api`. Nová databáze projde všemi migracemi naprázdno
 * a dostane jejich záznamy.
 *
 * @typedef {{ id: string, description: string, up: (db: import('mongodb').Db) => Promise<unknown> }} Migration
 */

/** @type {Migration[]} */
export const MIGRATIONS = [
  {
    id: 'n6-ops-expires-at',
    description: 'N6: TTL operací podle `expiresAt` místo indexu `at_1` (24 h)',
    async up(db) {
      const ops = db.collection('ops');
      const indexes = await ops.indexes().catch(() => []);
      if (indexes.some((index) => index.name === 'at_1')) await ops.dropIndex('at_1');
      // Operace bez `expiresAt` (z doby před N6) vyprší jako dřív, 24 h po vzniku.
      await ops.updateMany({ expiresAt: { $exists: false } }, [
        { $set: { expiresAt: { $add: ['$at', 86_400_000] } } },
      ]);
    },
  },
  {
    id: 'ts13-trash-summary',
    description: 'TS13: popis položky koše (`ops.trash`) u smazání z doby před TS13',
    async up(db) {
      const ops = db.collection('ops');
      // Před TS13 byl před-obraz vždy v operaci (žádné `opChunks`). Trvale smazané položky
      // před-obraz nemají a v koši se neukazují.
      const legacy = ops.find(
        { type: { $in: DELETE_OP_TYPES }, trash: { $exists: false }, purgedAt: null },
        { projection: { before: 1 } },
      );
      for await (const op of legacy) {
        await ops.updateOne({ _id: op._id }, { $set: { trash: trashSummary(op.before) } });
      }
    },
  },
  {
    id: 'ts46-retained-bytes',
    description:
      'TS46: `ops.retainedBytes`, úklid nepotřebných operací a počítadla `usage.retainedBytes`/`receipts`',
    up: backfillRetention,
  },
  {
    id: 'ts50-purged-trash-summary',
    description: 'TS50: souhrn (`ops.trash`) trvale smazané položky, kterou si ponechala značka',
    up: stripPurgedSummaries,
  },
  {
    id: 'ts60-drop-legacy-session-fields',
    description:
      'TS60: bez cookie z doby před TS7 nejsou potřeba `users.sessionVersion` ani `legacySessionsDisabled`',
    up: (db) =>
      db.collection('users').updateMany(
        {
          $or: [
            { sessionVersion: { $exists: true } },
            { legacySessionsDisabled: { $exists: true } },
          ],
        },
        { $unset: { sessionVersion: '', legacySessionsDisabled: '' } },
      ),
  },
  {
    id: 'f1-account-plan',
    description:
      'F1: tarif účtu; účty z doby před tarify dostanou `paid` bez konce (nic se jim nezhorší)',
    up: (db) =>
      db
        .collection('users')
        .updateMany(
          { plan: { $exists: false } },
          { $set: { plan: 'paid', planUntil: null, trialUntil: null } },
        ),
  },
];

/**
 * Spustí migrace, které ještě neproběhly.
 * @param {import('mongodb').Db} db
 * @param {{ log?: { info: (obj: object, msg: string) => void, warn: (obj: object, msg: string) => void },
 *   migrations?: Migration[] }} [options] `migrations` jen pro testy
 * @returns {Promise<string[]>} id migrací, které právě proběhly
 */
export async function runMigrations(db, { log, migrations = MIGRATIONS } = {}) {
  const records = db.collection('migrations');
  const applied = new Set(
    (await records.find({}, { projection: { _id: 1 } }).toArray()).map((r) => r._id),
  );
  // Záznam migrace, kterou tahle verze nezná: databázi už upravila novější verze API.
  const known = new Set(migrations.map((m) => m.id));
  const unknown = [...applied].filter((id) => !known.has(id));
  if (unknown.length) {
    log?.warn(
      { event: 'db.migration_unknown', ids: unknown },
      'database was migrated by a newer version',
    );
  }
  const ran = [];
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    const started = Date.now();
    await migration.up(db);
    const durationMs = Date.now() - started;
    await records.updateOne(
      { _id: migration.id },
      { $setOnInsert: { appliedAt: new Date(), durationMs, description: migration.description } },
      { upsert: true },
    );
    log?.info({ event: 'db.migration', id: migration.id, durationMs }, 'migration applied');
    ran.push(migration.id);
  }
  return ran;
}

/**
 * Stav migrací pro CLI: proběhlé s časem, čekající a neznámé (záznam bez migrace v seznamu,
 * např. po návratu ke starší verzi API).
 * @param {import('mongodb').Db} db
 */
export async function migrationStatus(db, migrations = MIGRATIONS) {
  const records = await db.collection('migrations').find({}).toArray();
  const byId = new Map(records.map((r) => [r._id, r]));
  const known = new Set(migrations.map((m) => m.id));
  return {
    applied: migrations
      .filter((m) => byId.has(m.id))
      .map((m) => ({ id: m.id, appliedAt: byId.get(m.id).appliedAt })),
    pending: migrations.filter((m) => !byId.has(m.id)).map((m) => m.id),
    unknown: records.filter((r) => !known.has(r._id)).map((r) => r._id),
  };
}
