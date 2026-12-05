import { COLLECTIONS, DomainError } from '@onward/domain';

/**
 * TS6: kvóty na objem dat jednoho účtu. Jeden uživatel tak nezaplní databázi a
 * nezpomalí ostatním API (každý příkaz načítá celý projekt, TS14). Hodnoty jde změnit
 * proměnnými `QUOTA_*` (config.js).
 */
export const DEFAULT_QUOTAS = {
  projects: 1_000,
  sections: 10_000,
  tasks: 50_000,
  /** Úkolů v jednom projektu (příkaz načítá celý projekt). Import dovolí 5 000 na soubor. */
  tasksPerProject: 5_000,
  /** Součet poznámek všech úkolů v bajtech UTF-8. */
  noteBytes: 50 * 1024 * 1024,
};

/** Pole `users.usage`: počet dokumentů po kolekcích a velikost poznámek. */
const USAGE_FIELDS = [...COLLECTIONS, 'noteBytes'];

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
 * přesun z jiného projektu, obnovení, import). Stav obsahuje všechny úkoly dotčených
 * projektů (`loadProjectState`), u importu jsou projekty nové.
 */
export function assertProjectTaskQuota(state, changes, quotas) {
  const upserts = changes.tasks?.upsert ?? [];
  const receiving = new Set(
    upserts
      .filter((task) => state.tasks.get(task._id)?.projectId !== task.projectId)
      .map((task) => task.projectId),
  );
  if (receiving.size === 0) return;
  const projectOf = new Map([...state.tasks].map(([id, task]) => [id, task.projectId]));
  for (const id of changes.tasks.remove) projectOf.delete(id);
  for (const task of upserts) projectOf.set(task._id, task.projectId);
  const counts = new Map();
  for (const projectId of projectOf.values()) {
    if (receiving.has(projectId)) counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
  }
  for (const [projectId, count] of counts) {
    if (count > quotas.tasksPerProject) {
      throw quotaError('tasksPerProject', quotas.tasksPerProject, projectId);
    }
  }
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
    if (user.usage[field] > quotas[field]) throw quotaError(field, quotas[field]);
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
  return usage;
}

function quotaError(quota, limit, projectId) {
  return new DomainError('QUOTA_EXCEEDED', `quota ${quota} (${limit}) exceeded`, [
    { quota, limit, ...(projectId ? { projectId } : {}) },
  ]);
}
