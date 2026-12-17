import { randomUUID } from 'node:crypto';
import {
  COLLECTIONS,
  COMMANDS,
  DELETE_OP_TYPES,
  DomainError,
  TRASH_RETENTION_DAYS,
  commandReads,
  executeCommand,
  parseInput,
} from '@onward/domain';
import { commandReceipt, replayReceipt } from './command-receipts.js';
import { fromDb, toDb } from './mapping.js';
import { opRetainedBytes, storeBefore, trashSummary } from './op-before.js';
import { loadCommandState } from './project-state.js';
import { pruneSuperseded } from './retention.js';
import {
  applyRetention,
  applyUsage,
  assertLabelQuota,
  assertProjectTaskQuota,
  changedDocs,
  usageDelta,
} from './usage.js';

/**
 * Volby transakce: čtení ze snímku, zápis potvrzený většinou replica setu.
 * @type {import('mongodb').TransactionOptions}
 */
export const TX_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
};

/** Kolekce, ve které příkaz typu `x.create` zakládá dokument. */
const CREATED_IN = {
  'project.create': 'projects',
  'section.create': 'sections',
  'task.create': 'tasks',
};

/**
 * Obecný běh příkazu (architektura 4.2). Vše proběhne v jedné transakci:
 *
 * 1. zjistí, které projekty příkaz potřebuje (`resolveScope`),
 * 2. načte z nich jen to, co příkaz čte (`commandReads`, TS14; filtr `ownerId`, I8),
 * 3. spustí čistou doménovou funkci → změny,
 * 4. uloží před-obraz dotčených dokumentů (pro „Zpět“),
 * 5. zapíše změny (`bulkWrite`), zvýší `rev` dotčených projektů,
 * 6. zaznamená operaci s pořadovým číslem `seq`.
 *
 * Když jiná transakce mezitím změnila stejný projekt, MongoDB vyhlásí
 * přechodnou chybu a `withTransaction` celý blok zopakuje nad čerstvými daty.
 *
 * @param {{ client: import('mongodb').MongoClient, db: import('mongodb').Db }} mongo
 * @param {{ type: keyof typeof COMMANDS, ownerId: string, input: unknown,
 *   resolveScope: (input: any, session: import('mongodb').ClientSession) =>
 *     Promise<import('./project-state.js').Scope>,
 *   opFields?: Record<string, unknown>,
 *   requestId?: string | string[],
 *   events?: import('../events/hub.js').EventHub, clientId?: string | null,
 *   afterWrite?: (session: import('mongodb').ClientSession) => Promise<void>,
 *   quotas: import('./usage.js').Quotas }} params
 *   `opFields` se přidají do záznamu operace, `afterWrite` běží ve stejné transakci po zápisu
 *   (koš: označí položku jako obnovenou; když hodí chybu, celá transakce se zruší).
 *   `quotas` = kvóty účtu (TS6), ověří je `writeChanges`.
 *   N18: `events` + `clientId` = oznámení změny ostatním zařízením (až po potvrzení transakce;
 *   opakování, replay potvrzení a idempotentní „vytvoř“ nic neoznamují).
 */
export async function runCommand(
  mongo,
  {
    type,
    ownerId,
    input: rawInput,
    resolveScope,
    opFields,
    afterWrite,
    quotas,
    requestId,
    events,
    clientId = null,
  },
) {
  const { client, db } = mongo;
  // Validace ještě před transakcí: neplatný vstup nemá smysl posílat do DB.
  const parsed = parseInput(type, rawInput);
  const receipt = commandReceipt(ownerId, requestId, type, parsed);
  const receipts = db.collection('commandReceipts');

  /** @type {import('../events/hub.js').ChangeEvent | null} */
  let event = null;
  const transact = () =>
    client.withSession((session) =>
      session.withTransaction(async () => {
        event = null;
        if (receipt) {
          const stored = await receipts.findOne({ _id: receipt._id }, { session });
          if (stored) return replayReceipt(receipt, stored);
          if (receipt.expiresAt.getTime() <= Date.now()) throw new DomainError('COMMAND_EXPIRED');
        }
        const finish = async (result, projectIds) => {
          if (receipt) {
            await receipts.insertOne({ ...receipt, opId: result.opId, projectIds }, { session });
            // TS46: počet potvrzení na účet je omezený (replay nic nepřidává, vrací se dřív).
            await applyRetention(db, ownerId, { receipts: 1 }, session, {
              receipts: quotas.receipts,
              plan: quotas.plan,
            });
          }
          return result;
        };
        const scope = await resolveScope(parsed, session);
        const { state, partial } = await loadCommandState(
          db,
          ownerId,
          scope,
          commandReads(type, parsed),
          session,
        );

        // Idempotence: opakovaný požadavek „vytvoř“ se stejným id vrátí existující dokument.
        const createdIn = CREATED_IN[type];
        const createdId = createdIn && 'id' in parsed ? parsed.id : null;
        if (createdId && state[createdIn].has(createdId)) {
          const created = state[createdIn].get(createdId);
          return finish(
            {
              opId: null,
              rev: {},
              changes: { [createdIn]: { upsert: [created], remove: [] } },
            },
            [createdIn === 'projects' ? createdId : created.projectId],
          );
        }

        const now = new Date();
        const { changes } = executeCommand(type, state, parsed, now);
        assertLoadedFully(partial, changes);
        const affected = affectedProjects(state, changes);
        const before = beforeImage(state, changes, ownerId);

        await writeChanges(db, ownerId, changes, session, state, quotas);
        const projects = await bumpRevisions(db, ownerId, affected.live, session);
        if (projects.length) {
          const removed = changes.projects?.remove ?? [];
          changes.projects = { upsert: projects, remove: removed };
        }

        let opId = null;
        if (COMMANDS[type].recordsOp) {
          opId = await recordOperation(db, session, {
            ownerId,
            type,
            at: now,
            projectIds: affected.all,
            before,
            quotas,
            ...opFields,
          });
        }
        await afterWrite?.(session);
        const rev = Object.fromEntries(projects.map((p) => [p._id, p.rev]));
        if (events && affected.all.length > 0) {
          event = { ownerId, projectIds: affected.all, rev, opId, clientId };
          await events.record(event, session);
        }
        return finish({ opId, rev, changes }, affected.all);
      }, TX_OPTIONS),
    );

  try {
    const result = await transact();
    if (event) events.publish(event);
    return result;
  } catch (error) {
    // Při souběhu může vítěz zapsat stejný klíč dřív; poražená transakce se celá vrátí.
    if (receipt && error.code === 11000) {
      const stored = await receipts.findOne({ _id: receipt._id });
      if (stored) return replayReceipt(receipt, stored);
    }
    throw error;
  }
}

/**
 * TS14: sourozenci načtení jen kvůli pořadí (`groups` v `commandReads`) nemají všechna pole.
 * Kdyby je příkaz změnil nebo smazal, zapsal by neúplný dokument (nebo neúplný před-obraz),
 * proto taková chyba v popisu čtení skončí 500 dřív, než se cokoli zapíše.
 */
export function assertLoadedFully(partial, changes) {
  const touched = [
    ...(changes.tasks?.upsert ?? []).map((t) => t._id),
    ...(changes.tasks?.remove ?? []),
  ];
  const incomplete = touched.find((taskId) => partial.has(taskId));
  if (incomplete) throw new Error(`task ${incomplete} was loaded only for ordering (TS14)`);
}

/**
 * Projekty, kterých se změny týkají: přímo změněné projekty a projekty
 * změněných oddílů a úkolů (u přesunu mezi projekty zdroj i cíl).
 */
export function affectedProjects(state, changes) {
  const all = new Set();
  for (const name of COLLECTIONS) {
    const change = changes[name];
    if (!change) continue;
    for (const doc of change.upsert) {
      all.add(name === 'projects' ? doc._id : doc.projectId);
      const previous = state[name].get(doc._id);
      if (previous && name !== 'projects') all.add(previous.projectId);
    }
    for (const id of change.remove) {
      all.add(name === 'projects' ? id : state[name].get(id)?.projectId);
    }
  }
  all.delete(undefined);
  const removed = new Set(changes.projects?.remove ?? []);
  return { all: [...all], live: [...all].filter((id) => !removed.has(id)) };
}

/**
 * Před-obraz: každý dotčený dokument ve stavu PŘED změnou.
 * `doc: null` znamená, že dokument příkaz vytvořil (undo ho smaže).
 */
export function beforeImage(state, changes, ownerId) {
  const before = [];
  for (const name of COLLECTIONS) {
    const change = changes[name];
    if (!change) continue;
    for (const id of [...change.upsert.map((d) => d._id), ...change.remove]) {
      const doc = state[name].get(id);
      before.push({ c: name, _id: id, doc: doc ? toDb(doc, ownerId) : null });
    }
  }
  return before;
}

/**
 * Zapíše změny po kolekcích jedním `bulkWrite`. Nové dokumenty se vkládají
 * (`insertOne`), takže id, které už existuje jinde, skončí chybou duplicitního
 * klíče a nikdy nepřepíše cizí dokument.
 *
 * TS6: po zápisu kvóta úkolů v projektu a využití účtu (`users.usage`) s jeho kvótami, F3 kvóta
 * různých štítků; překročení vyhodí QUOTA_EXCEEDED a zruší celou transakci. TS14: úkoly
 * v projektu počítá databáze (stav příkazu celý projekt neobsahuje).
 */
export async function writeChanges(db, ownerId, changes, session, state, quotas) {
  for (const name of COLLECTIONS) {
    const change = changes[name];
    if (!change) continue;
    const ops = [
      ...change.remove.map((id) => ({ deleteOne: { filter: { _id: id, ownerId } } })),
      ...change.upsert.map((doc) =>
        state[name].has(doc._id)
          ? { replaceOne: { filter: { _id: doc._id, ownerId }, replacement: toDb(doc, ownerId) } }
          : { insertOne: { document: toDb(doc, ownerId) } },
      ),
    ];
    await db.collection(name).bulkWrite(ops, { session, ordered: true });
  }
  await assertProjectTaskQuota(db, ownerId, state, changes, session, quotas);
  await assertLabelQuota(db, ownerId, state, changes, session, quotas);
  await applyUsage(db, ownerId, usageDelta(changedDocs(state, changes)), session, quotas);
}

/**
 * Zvýší revizi projektů. Dvě souběžné transakce nad stejným projektem tak
 * vždy zapisují do stejného dokumentu a jedna z nich se zopakuje (write skew).
 * @returns {Promise<any[]>} projekty po změně (doménový tvar)
 */
export async function bumpRevisions(db, ownerId, projectIds, session) {
  const out = [];
  for (const _id of projectIds) {
    const doc = await db
      .collection('projects')
      .findOneAndUpdate(
        { _id, ownerId },
        { $inc: { rev: 1 } },
        { session, returnDocument: 'after' },
      );
    if (doc) out.push(fromDb(doc));
  }
  return out;
}

/**
 * Uloží operaci pro „Zpět“. Pořadové číslo `seq` z čítače uživatele určuje,
 * která operace je poslední (I9). Inkrement čítače zároveň serializuje
 * zápisy jednoho vlastníka.
 *
 * TS13: smazání nese popis položky koše (`trash`) a velký před-obraz jde do `opChunks`
 * (op-before.js), takže smazání velkého projektu nenarazí na limit dokumentu 16 MiB.
 * TS46: `quotas` ověří strop zadržených dat (retention.js); bez nich se jen účtuje.
 */
export async function recordOperation(
  db,
  session,
  { ownerId, type, at, projectIds, before, quotas, ...extra },
) {
  const user = await db
    .collection('users')
    .findOneAndUpdate(
      { _id: ownerId },
      { $inc: { opSeq: 1 } },
      { session, returnDocument: 'after' },
    );
  if (!user) throw new DomainError('UNAUTHORIZED', 'user vanished');
  const opId = randomUUID();
  // TTL: smazané položky drží koš 30 dní, ostatní operace stačí pro „Zpět“ 24 h.
  const expiresAt = new Date(at.getTime() + opRetentionMs(type));
  const trash = DELETE_OP_TYPES.includes(type) ? { trash: trashSummary(before) } : {};
  const { stored, chunkBytes } = await storeBefore(db, session, {
    opId,
    ownerId,
    expiresAt,
    before,
  });
  const doc = {
    _id: opId,
    ownerId,
    seq: user.opSeq,
    type,
    at,
    expiresAt,
    projectIds,
    ...stored,
    ...(chunkBytes > 0 && { chunkBytes }),
    ...trash,
    undoneAt: null,
    ...extra,
  };
  // TS46: předchozí operaci, která už není potřeba, uvolní zápis nové.
  const freed = await pruneSuperseded(db, session, ownerId, user.opSeq);
  const retainedBytes = opRetainedBytes(doc);
  await db.collection('ops').insertOne({ ...doc, retainedBytes }, { session });
  // TS46: strop zadržených dat platí pro každou operaci (velké hromadné změny, import, obnova
  // z koše i smazání). Nad stropem projde jen změna, která zadržená data nezvětší, a při chybě
  // se celá transakce včetně zápisu dokumentů vrátí.
  await applyRetention(
    db,
    ownerId,
    { retainedBytes: retainedBytes + chunkBytes - freed },
    session,
    quotas ? { retainedBytes: quotas.retainedBytes, plan: quotas.plan } : {},
  );
  return opId;
}

const DAY_MS = 86_400_000;

/** Jak dlouho operace zůstane v databázi (TTL index na `expiresAt`). */
export function opRetentionMs(type) {
  return DELETE_OP_TYPES.includes(type) ? TRASH_RETENTION_DAYS * DAY_MS : DAY_MS;
}
