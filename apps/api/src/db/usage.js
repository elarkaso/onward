import { COLLECTIONS, DomainError } from '@onward/domain';

/**
 * Kvóty účtu: kvóty instance omezené tarifem (`planQuotas`, F1). `plan` jde do chyby.
 * @typedef {typeof DEFAULT_QUOTAS & { plan?: import('../plans.js').PlanId }} Quotas
 */

/**
 * TS6: kvóty na objem dat jednoho účtu. Jeden uživatel tak nezaplní databázi a
 * nezpomalí ostatním API. Hodnoty jde změnit proměnnými `QUOTA_*` (config.js).
 */
export const DEFAULT_QUOTAS = {
  projects: 1_000,
  sections: 10_000,
  tasks: 50_000,
  /**
   * Úkolů v jednom projektu (smazání, export a obrazovka projektu pracují s celým projektem).
   * Import dovolí 5 000 na soubor.
   */
  tasksPerProject: 5_000,
  /** Součet poznámek všech úkolů v bajtech UTF-8. */
  noteBytes: 50 * 1024 * 1024,
  /**
   * TS46: zadržená data účtu pro „Zpět“ a koš v bajtech (skutečná velikost uložených operací:
   * smazané položky na 30 dní, ostatní operace do další změny). Změna, která je zvětší nad strop,
   * vrací `QUOTA_EXCEEDED`; neutrální a klesající změny, „Zpět“ a trvalé smazání projdou vždy.
   * Strop má přesáhnout několik plných účtů: nejvíc zabírá `noteBytes`.
   */
  retainedBytes: 256 * 1024 * 1024,
  /** TS46: potvrzení příkazů (`commandReceipts`) účtu; po 14 dnech vyprší. */
  receipts: 50_000,
  /**
   * F3: různých štítků účtu (seznam štítků, filtr hledání a paleta je načítají celé). Štítků
   * na úkolu a jejich délku omezuje doména (`LABEL_LIMITS`).
   */
  labels: 1_000,
};

/** Pole `users.usage`: počet dokumentů po kolekcích a velikost poznámek. */
const USAGE_FIELDS = [...COLLECTIONS, 'noteBytes'];

/** Pole `users.usage` spravovaná mimo `applyUsage`: zadržené bajty operací a počet potvrzení (TS46). */
const RETENTION_FIELDS = ['retainedBytes', 'receipts'];

const noteBytes = (task) => (task?.note ? Buffer.byteLength(task.note) : 0);

/**
 * Změna využití z před-obrazu a nových verzí dokumentů.
 * @param {Iterable<{ c: string, before: any, after: any }>} entries `null` = neexistuje
 */
export function usageDelta(entries) {
  const delta = Object.fromEntries(USAGE_FIELDS.map((field) => [field, 0]));
  for (const { c, before, after } of entries) {
    delta[c] += (after ? 1 : 0) - (before ? 1 : 0);
    if (c === 'tasks') delta.noteBytes += noteBytes(after) - noteBytes(before);
  }
  return delta;
}

/**
 * Změny příkazu (`{ upsert, remove }` po kolekcích) nad stavem před příkazem → položky
 * pro `usageDelta`.
 */
export function* changedDocs(state, changes) {
  for (const c of COLLECTIONS) {
    const change = changes[c];
    if (!change) continue;
    for (const id of change.remove) yield { c, before: state[c].get(id), after: null };
    for (const doc of change.upsert) yield { c, before: state[c].get(doc._id), after: doc };
  }
}

/**
 * Kvóta úkolů v projektu: jen projekty, do kterých příkaz úkoly přidává (nový úkol,
 * přesun z jiného projektu, obnovení, import). Volá se po zápisu ve stejné transakci, takže
 * počet z databáze změnu obsahuje (TS14: stav příkazu nemá všechny úkoly projektu). Počítá
 * se nejvýš do kvóty + 1.
 */
export async function assertProjectTaskQuota(db, ownerId, state, changes, session, quotas) {
  const receiving = new Set(
    (changes.tasks?.upsert ?? [])
      .filter((task) => state.tasks.get(task._id)?.projectId !== task.projectId)
      .map((task) => task.projectId),
  );
  const limit = quotas.tasksPerProject;
  for (const projectId of receiving) {
    const count = await db
      .collection('tasks')
      .countDocuments({ ownerId, projectId }, { session, limit: limit + 1 });
    if (count > limit) throw quotaError('tasksPerProject', limit, quotas.plan, projectId);
  }
}

/**
 * F3: kvóta různých štítků účtu. Kontroluje se jen, když změna přidá úkolu štítek, který předtím
 * neměl; volá se po zápisu ve stejné transakci, takže počet změnu obsahuje. Počítá databáze
 * (`distinct` nad indexem `{ownerId, labels, done}`), počítadlo v `users.usage` se nevede:
 * přejmenování nebo smazání štítku by ho jinak muselo přepočítat celé.
 */
export async function assertLabelQuota(db, ownerId, state, changes, session, quotas) {
  const added = (changes.tasks?.upsert ?? []).some((task) => {
    const before = state.tasks.get(task._id)?.labels ?? [];
    return (task.labels ?? []).some((label) => !before.includes(label));
  });
  if (added) await assertLabelCount(db, ownerId, session, quotas);
}

/** F3: počet různých štítků účtu je nejvýš kvóta `labels` (jinak QUOTA_EXCEEDED). */
export async function assertLabelCount(db, ownerId, session, quotas) {
  const count = await countLabels(db, ownerId, session);
  if (count > quotas.labels) throw quotaError('labels', quotas.labels, quotas.plan);
}

/**
 * F3: počet různých štítků účtu.
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {import('mongodb').ClientSession} [session]
 */
export async function countLabels(db, ownerId, session) {
  // `$type`: úkoly bez štítků index vede pod `null`, ten se nepočítá.
  const filter = { ownerId, labels: { $type: 'string' } };
  return (await db.collection('tasks').distinct('labels', filter, { session })).length;
}

/**
 * Připočte změnu k `users.usage` ve stejné transakci a ověří kvóty. Kontroluje se jen to,
 * co roste: smazat jde vždy, i když je účet nad kvótou (např. po jejím snížení).
 * Účet bez `usage` (z doby před TS6) se změří celý; transakce už vidí vlastní zápisy,
 * takže měření změnu obsahuje.
 */
export async function applyUsage(db, ownerId, delta, session, quotas) {
  const growing = USAGE_FIELDS.filter((field) => delta[field] > 0);
  if (USAGE_FIELDS.every((field) => delta[field] === 0)) return;
  const users = db.collection('users');
  const inc = Object.fromEntries(USAGE_FIELDS.map((field) => [`usage.${field}`, delta[field]]));
  let user = await users.findOneAndUpdate(
    { _id: ownerId, usage: { $exists: true } },
    { $inc: inc },
    { session, returnDocument: 'after', projection: { usage: 1 } },
  );
  if (!user) {
    const usage = await measureUsage(db, ownerId, session);
    user = await users.findOneAndUpdate(
      { _id: ownerId },
      { $set: { usage } },
      { session, returnDocument: 'after', projection: { usage: 1 } },
    );
    if (!user) return;
  }
  for (const field of growing) {
    if (user.usage[field] > quotas[field]) throw quotaError(field, quotas[field], quotas.plan);
  }
}

/** Využití spočítané z dat (účet bez `usage`). */
export async function measureUsage(db, ownerId, session) {
  const usage = {};
  for (const c of COLLECTIONS) {
    usage[c] = await db.collection(c).countDocuments({ ownerId }, { session });
  }
  const [notes] = await db
    .collection('tasks')
    .aggregate(
      [
        { $match: { ownerId, note: { $type: 'string', $ne: '' } } },
        { $group: { _id: null, bytes: { $sum: { $strLenBytes: '$note' } } } },
      ],
      { session },
    )
    .toArray();
  usage.noteBytes = notes?.bytes ?? 0;
  return { ...usage, ...(await measureRetention(db, ownerId, session)) };
}

/**
 * TS46: zadržená data z databáze: součet `retainedBytes` operací a jejich částí (`opChunks`,
 * podle `ownerId`) a počet potvrzení. Co už vypršelo, ale TTL monitor to ještě nesmazal, se
 * počítá, dokud dokument existuje. Počítadlo se tak s vypršením vyrovná při dalším měření a
 * nespadne pod skutečný stav: ani části, jejichž operaci TTL smazal dřív (vyprší o hodinu později).
 * Zadržené jsou i drobná pole, která operace dostane později (`undoneAt`, `restoredAt`,
 * `purgedAt`); jejich velikost je rezervovaná už při zápisu (`op-before.js`).
 */
export async function measureRetention(db, ownerId, session) {
  const sum = async (collection) => {
    const [total] = await db
      .collection(collection)
      .aggregate(
        [{ $match: { ownerId } }, { $group: { _id: null, bytes: { $sum: '$retainedBytes' } } }],
        { session },
      )
      .toArray();
    return total?.bytes ?? 0;
  };
  return {
    retainedBytes: (await sum('ops')) + (await sum('opChunks')),
    receipts: await db.collection('commandReceipts').countDocuments({ ownerId }, { session }),
  };
}

/**
 * TS46: připočte (nebo odečte) zadržená data ve stejné transakci jako zápis, který je změnil.
 * `enforce` = `{ pole: strop }`: růst pole (kladná změna) nad stropem vyhodí `QUOTA_EXCEEDED`,
 * neutrální nebo klesající změna projde vždy (i když je účet nad stropem). Počítadlo zná jen zápisy API; vypršení (TTL)
 * ho nesníží, proto se nad stropem před odmítnutím přeměří z dat.
 * Účet bez počítadel se změří celý (transakce už vidí vlastní zápisy).
 * @param {Partial<Record<'retainedBytes' | 'receipts', number>>} delta
 * @param {Partial<Record<'retainedBytes' | 'receipts', number | undefined>> & { plan?: string }} [enforce]
 *   `plan` = tarif účtu do chyby (F1)
 */
export async function applyRetention(db, ownerId, delta, session, enforce = {}) {
  const inc = Object.fromEntries(
    RETENTION_FIELDS.map((field) => [`usage.${field}`, delta[field] ?? 0]),
  );
  if (RETENTION_FIELDS.every((field) => !delta[field])) return;
  const users = db.collection('users');
  const options = {
    session,
    returnDocument: /** @type {const} */ ('after'),
    projection: { usage: 1 },
  };
  let measured = false;
  let user = await users.findOneAndUpdate(
    {
      _id: ownerId,
      ...Object.fromEntries(RETENTION_FIELDS.map((f) => [`usage.${f}`, { $exists: true }])),
    },
    { $inc: inc },
    options,
  );
  if (!user) {
    const usage = await measureUsage(db, ownerId, session);
    user = await users.findOneAndUpdate({ _id: ownerId }, { $set: { usage } }, options);
    if (!user) return;
    measured = true;
  }
  for (const field of RETENTION_FIELDS) {
    const limit = enforce[field];
    // Změna, která zadržená data nezvětší, projde i nad stropem (po snížení stropu, po upgradu).
    if (limit === undefined || !(delta[field] > 0) || user.usage[field] <= limit) continue;
    if (!measured) {
      const fresh = await measureRetention(db, ownerId, session);
      await users.updateOne(
        { _id: ownerId },
        { $set: { 'usage.retainedBytes': fresh.retainedBytes, 'usage.receipts': fresh.receipts } },
        { session },
      );
      user.usage = { ...user.usage, ...fresh };
      measured = true;
    }
    if (user.usage[field] > limit) throw quotaError(field, limit, enforce.plan);
  }
}

/**
 * Chyba překročené kvóty. F1: `plan` = tarif účtu, web podle něj vysvětlí limit tarifu.
 * @param {string} quota @param {number} limit @param {string} [plan] @param {string} [projectId]
 */
export function quotaError(quota, limit, plan, projectId) {
  return new DomainError('QUOTA_EXCEEDED', `quota ${quota} (${limit}) exceeded`, [
    { quota, limit, ...(plan ? { plan } : {}), ...(projectId ? { projectId } : {}) },
  ]);
}
