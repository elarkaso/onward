import { accountToken, isLogoutPending, isSameAccount } from './logoutIntent.js';

/**
 * TS41: fronta čekajících příkazů v IndexedDB. Každý příkaz je samostatný záznam podle klíče
 * požadavku (`requestId`, tedy i `Idempotency-Key`, TS33), takže ho nepřepíše snímek cache,
 * jiná karta ani vypršení cache. Zápis začíná hned při spuštění příkazu a za uložený se
 * považuje až po dokončení transakce (`oncomplete`).
 *
 * Vlastní databáze, ne `query-cache` z `persist.js`: fronta má jinou životnost než cache
 * (cache se zahazuje po týdnu nebo při změně verze, fronta jen odesláním či odhlášením).
 */

const DB_NAME = 'onward-queue';
const COMMANDS = 'commands';
const META = 'meta';
const LEGACY_MIGRATED = 'legacyMigrated';

/**
 * @typedef {import('../api/useCommand.js').CommandVariables} CommandVariables
 * @typedef {{ key: string, seq: number, owner: string, variables: CommandVariables }} QueuedCommand
 * @typedef {'saving' | 'stored' | 'failed'} CommandState
 */

/** Klíč záznamu: `requestId`; příkaz uložený před TS33 ho nemá a dostane `queueKey`. */
export const commandKey = (/** @type {CommandVariables | undefined} */ variables) =>
  variables?.requestId ?? variables?.queueKey;

/** Identita této karty. Záznamy označuje vlastníkem, kterého ostatní karty poznají podle zámku. */
const TAB_ID = crypto.randomUUID();
const lockName = (/** @type {string} */ owner) => `onward.queue.${owner}`;
// Zámek drží karta po celou dobu života; po zavření se uvolní a její záznamy může převzít jiná.
if (typeof navigator !== 'undefined' && navigator.locks) {
  navigator.locks.request(lockName(TAB_ID), () => new Promise(() => {})).catch(() => {});
}

/** Žije karta, která záznam založila? Bez Web Locks to nelze zjistit: záznam se pak převezme. */
async function ownerAlive(/** @type {string} */ owner) {
  if (owner === TAB_ID) return true;
  if (typeof navigator === 'undefined' || !navigator.locks) return false;
  return navigator.locks.request(lockName(owner), { ifAvailable: true }, (lock) => lock === null);
}

const ownerGoneListeners = new Set();
const watchedOwners = new Set();

/**
 * Zavolá se, když zanikne karta, jejíž příkazy jsme při obnově nechali být (žila). Její zámek
 * se uvolní a my ho krátce získáme: obnova stránky tak nezávisí na tom, kdo dřív doběhne.
 * @param {() => void} listener
 */
export function onOwnerGone(listener) {
  ownerGoneListeners.add(listener);
  return () => ownerGoneListeners.delete(listener);
}

function watchOwner(/** @type {string} */ owner) {
  if (watchedOwners.has(owner) || typeof navigator === 'undefined' || !navigator.locks) return;
  watchedOwners.add(owner);
  navigator.locks
    .request(lockName(owner), () => {
      watchedOwners.delete(owner);
      for (const listener of ownerGoneListeners) listener();
    })
    .catch(() => watchedOwners.delete(owner));
}

/** @type {Promise<IDBDatabase> | undefined} */
let dbPromise;

function openDb() {
  if (dbPromise) return dbPromise;
  const opening = new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(COMMANDS, { keyPath: 'key' });
      open.result.createObjectStore(META);
    };
    open.onsuccess = () => {
      const db = open.result;
      const reset = () => {
        db.close();
        if (dbPromise === opening) dbPromise = undefined;
      };
      db.onversionchange = reset;
      db.onclose = reset;
      resolve(db);
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('onward-queue blocked'));
  });
  dbPromise = /** @type {Promise<IDBDatabase>} */ (opening);
  opening.catch(() => {
    if (dbPromise === opening) dbPromise = undefined;
  });
  return dbPromise;
}

/**
 * Jedna transakce. `work` běží ve chvíli, kdy transakce vznikne (a proto může ještě
 * zkontrolovat, jestli zápis nepřekonalo odhlášení), a výsledek ohlásí přes `out.value`.
 * Splní se až po `oncomplete`, tedy po potvrzení zápisu.
 * @template T
 * @param {IDBTransactionMode} mode
 * @param {(tx: IDBTransaction, out: { value?: T }) => void} work
 * @returns {Promise<T | undefined>}
 */
async function transact(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    /** @type {{ value?: T }} */
    const out = {};
    const tx = db.transaction([COMMANDS, META], mode, { durability: 'strict' });
    tx.oncomplete = () => resolve(out.value);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
    try {
      work(tx, out);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

// ---------------------------------------------------------------------------------------
// Stav uložení pro UI: „čeká v tomto zařízení“ se smí zobrazit až po potvrzeném zápisu.
// ---------------------------------------------------------------------------------------

/** @type {ReadonlyMap<string, CommandState>} */
let states = new Map();
const listeners = new Set();

function setState(/** @type {string} */ key, /** @type {CommandState | undefined} */ state) {
  if (states.get(key) === state) return;
  const next = new Map(states);
  if (state) next.set(key, state);
  else next.delete(key);
  states = next;
  for (const listener of listeners) listener();
}

/** Pro `useSyncExternalStore`: neměnná mapa, nová při každé změně. */
export const getCommandStates = () => states;
export function subscribeCommandStates(/** @type {() => void} */ listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---------------------------------------------------------------------------------------
// Zápisy
// ---------------------------------------------------------------------------------------

/** Mění se při smazání zařízení (odhlášení): zápis, který ho nepřežil, se už neprovede. */
let generation = 0;
/** Poslední operace nad záznamem; další se řadí za ni (smazání nepředběhne zápis). */
const operations = new Map();
let lastSeq = 0;
/** Pořadí příkazů: čas v mikrosekundách, v jedné kartě striktně rostoucí. */
const nextSeq = () => (lastSeq = Math.max(lastSeq + 1, Date.now() * 1000));

/**
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} operation
 * @returns {Promise<T | void>}
 */
function enqueue(key, operation) {
  const previous = operations.get(key);
  const run = () => operation().catch(() => {});
  const next = previous ? previous.then(run) : run();
  operations.set(key, next);
  next.then(() => {
    if (operations.get(key) === next) operations.delete(key);
  });
  return next;
}

/**
 * Začne zapisovat příkaz do zařízení (hned, synchronně vyvolá zápis) a splní se po potvrzení
 * transakce. Nikdy nevyhazuje výjimku: `false` = příkaz v zařízení není (zápis selhal nebo
 * ho předběhlo odhlášení); příkaz se pak odešle jen z paměti.
 * @param {CommandVariables} variables
 * @returns {Promise<boolean>}
 */
export function saveCommand(variables) {
  const key = commandKey(variables);
  const logout = accountToken();
  if (!key || isLogoutPending(logout)) return Promise.resolve(false);
  const started = generation;
  setState(key, 'saving');
  /** @type {QueuedCommand} */
  let entry;
  try {
    entry = { key, seq: nextSeq(), owner: TAB_ID, variables: structuredClone(variables) };
  } catch {
    setState(key, 'failed');
    return Promise.resolve(false);
  }
  return /** @type {Promise<boolean>} */ (
    enqueue(key, async () => {
      let stored = false;
      try {
        stored =
          (await transact('readwrite', (tx, out) => {
            // Odhlášení (i z jiné karty) mohlo přijít, než transakce vznikla.
            if (started !== generation || accountToken() !== logout) return;
            tx.objectStore(COMMANDS).put(entry);
            out.value = true;
          })) === true;
      } catch {
        stored = false;
      }
      // Příkaz mezitím skončil (`discardCommand`) nebo ho smazalo odhlášení: stav se nevrací.
      if (started === generation && states.get(key) === 'saving') {
        // Zápis, který nic nezapsal, protože ho předběhlo odhlášení, stav nemění.
        if (stored) setState(key, 'stored');
        else setState(key, accountToken() === logout ? 'failed' : undefined);
      }
      return stored;
    }).then((stored) => stored === true)
  );
}

/** Příkaz skončil (odeslán, nebo definitivně odmítnut): záznam zmizí. */
export function discardCommand(/** @type {string | undefined} */ key) {
  if (!key) return Promise.resolve();
  setState(key, undefined);
  return enqueue(key, () =>
    transact('readwrite', (tx) => {
      tx.objectStore(COMMANDS).delete(key);
    }),
  );
}

/**
 * Doplní proměnné uloženého příkazu (např. `retryAt` po `Retry-After`). Chybějící záznam,
 * třeba smazaný odhlášením, nevytvoří znovu.
 * @param {string | undefined} key
 * @param {Partial<CommandVariables>} patch
 */
export function updateCommand(key, patch) {
  if (!key) return Promise.resolve();
  const started = generation;
  return enqueue(key, () =>
    transact('readwrite', (tx) => {
      if (started !== generation) return;
      const commands = tx.objectStore(COMMANDS);
      const read = commands.get(key);
      read.onsuccess = () => {
        const entry = read.result;
        if (entry?.owner === TAB_ID) {
          commands.put({ ...entry, variables: { ...entry.variables, ...patch } });
        }
      };
    }),
  );
}

/** Odhlášení, jiný účet: smaže všechny záznamy a zruší zápisy, které ještě neproběhly. */
export function clearCommands() {
  generation++;
  states = new Map();
  for (const listener of listeners) listener();
  return transact('readwrite', (tx) => {
    tx.objectStore(COMMANDS).clear();
  }).then(() => undefined);
}

// ---------------------------------------------------------------------------------------
// Obnovení
// ---------------------------------------------------------------------------------------

/**
 * Převede příkazy z dřívějšího jediného snímku cache (před TS41) do fronty. Proběhne jednou:
 * značka v téže transakci zajistí, že starý snímek už příkaz, který mezitím odešel, neoživí.
 * @param {{ variables?: CommandVariables }[]} legacy čekající mutace z uložené cache, v pořadí
 * @returns {Promise<QueuedCommand[]>}
 */
async function migrateLegacy(legacy) {
  const started = generation;
  const logout = accountToken();
  const entries = legacy.flatMap(({ variables }) => {
    if (!variables?.type) return [];
    const cloned = structuredClone(variables);
    cloned.accountRevision ??= logout; // patří účtu, který cache uložila
    const key = commandKey(cloned) ?? (cloned.queueKey = `legacy:${crypto.randomUUID()}`);
    return [
      /** @type {QueuedCommand} */ ({ key, seq: nextSeq(), owner: TAB_ID, variables: cloned }),
    ];
  });
  const migrated = await transact('readwrite', (tx, out) => {
    const meta = tx.objectStore(META);
    const flag = meta.get(LEGACY_MIGRATED);
    flag.onsuccess = () => {
      if (flag.result || started !== generation || accountToken() !== logout) return;
      meta.put(true, LEGACY_MIGRATED);
      const commands = tx.objectStore(COMMANDS);
      for (const entry of entries) commands.put(entry);
      out.value = entries;
    };
  });
  return migrated ?? [];
}

/**
 * Načte příkazy, které má tato karta odeslat: převedené ze starého snímku a ty, jejichž
 * karta už není (zavřená, obnovená). Převzetí je porovnání s původním vlastníkem v transakci,
 * takže dvě karty nepřevezmou totéž. Záznamy jiného účtu (jiná revize odhlášení) se zahodí.
 * @param {{ variables?: CommandVariables }[]} [legacy]
 * @returns {Promise<{ commands: QueuedCommand[], migrated: Set<string> }>}
 */
export async function claimCommands(legacy = []) {
  const started = generation;
  const logout = accountToken();
  const migrated = await migrateLegacy(legacy);
  const all = /** @type {QueuedCommand[]} */ (
    (await transact('readonly', (tx, out) => {
      const read = tx.objectStore(COMMANDS).getAll();
      read.onsuccess = () => {
        out.value = read.result;
      };
    })) ?? []
  );
  const alive = new Map();
  for (const { owner } of all) {
    if (alive.has(owner)) continue;
    const living = await ownerAlive(owner);
    alive.set(owner, living);
    if (living && owner !== TAB_ID) watchOwner(owner);
  }
  const mine = new Set(migrated.map((entry) => entry.key));
  const candidates = all.filter((entry) => !mine.has(entry.key));
  const claimed = /** @type {QueuedCommand[]} */ (
    (await transact('readwrite', (tx, out) => {
      out.value = [];
      if (started !== generation || accountToken() !== logout) return;
      const commands = tx.objectStore(COMMANDS);
      for (const seen of candidates) {
        const read = commands.get(seen.key);
        read.onsuccess = () => {
          const entry = read.result;
          if (!entry || entry.owner !== seen.owner) return;
          const revision = entry.variables?.accountRevision;
          if (revision !== undefined && !isSameAccount(revision, logout)) {
            commands.delete(entry.key); // zbylo po jiném přihlášení: neposílat pod novým účtem
          } else if (!alive.get(entry.owner)) {
            const adopted = { ...entry, owner: TAB_ID };
            commands.put(adopted);
            out.value?.push(adopted);
          }
        };
      }
    })) ?? []
  );
  const commands = [...migrated, ...claimed].sort((a, b) => a.seq - b.seq);
  if (started === generation) for (const { key } of commands) setState(key, 'stored');
  return { commands, migrated: new Set(migrated.map((entry) => entry.key)) };
}
