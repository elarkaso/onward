import { randomUUID } from 'node:crypto';
import { DomainError } from '@onward/domain';
import { PLANS, effectivePlan } from '../plans.js';

/**
 * N18: rozesílání změn přihlášeným zařízením (SSE `GET /api/events`).
 *
 * Zdroj událostí (`backend`):
 * - `memory` (výchozí, jedna instance API): událost se po potvrzení transakce rozešle přímo
 *   z paměti procesu.
 * - `changestream` (víc instancí API nad jednou replica set): transakce zapíše událost do
 *   kolekce `changeEvents` a každá instance ji čte z change streamu databáze. Change stream
 *   doručí jen potvrzené zápisy, takže „až po potvrzení“ platí i napříč instancemi. Stejný
 *   stream nese i smazání záznamů z `sessions` (odhlášení na jiné instanci, vypršení TTL).
 *
 * Odvolání přihlášení ukončí spojení vždy: místní odhlášení hned (`revokeSession`,
 * `revokeOwner`), cokoli jiného (CLI, jiná instance, vypršení) nejpozději při příští kontrole
 * `revalidateMs` (`revalidate`: záznam existuje, nevypršel a verze údajů účtu sedí).
 * F1: živá synchronizace patří placenému tarifu; spojení účtu, který ho ztratí, skončí
 * stejnou kontrolou (`plan-required`).
 */

/** Výchozí meze; testy je přepisují přes `config.events`. */
export const EVENT_DEFAULTS = {
  backend: /** @type {'memory' | 'changestream'} */ ('memory'),
  heartbeatMs: 25_000,
  revalidateMs: 15_000,
  /** Souběžných spojení jednoho přihlášení (víc panelů téhož prohlížeče sdílí cookie). */
  maxPerSession: 8,
  /** TS48: spojení všech přihlášení jednoho účtu; jeden účet nesmí zaplnit `maxTotal`. */
  maxPerOwner: 32,
  maxTotal: 2000,
  /** Kolik bajtů smí čekat v odesílací frontě spojení, než se pomalý klient odpojí. */
  maxBufferedBytes: 64 * 1024,
  /** Jak dlouho smí být spojení zablokované bez odběru dat. */
  stallMs: 60_000,
  /** Jak dlouho zůstává záznam `changeEvents` (doručuje se hned, TTL jen uklízí). */
  outboxTtlMs: 10 * 60_000,
};

export const REVOKED_FRAME = 'event: session-revoked\ndata: {}\n\n';
/**
 * F1: tarif účtu živou synchronizaci nemá (konec zkušební doby, nižší tarif). Přihlášení
 * platí dál, klient se jen znovu nepřipojuje.
 */
export const PLAN_FRAME = 'event: plan-required\ndata: {"feature":"liveSync"}\n\n';
export const HEARTBEAT_FRAME = ': ping\n\n';

/** @param {string} name @param {unknown} data */
const frame = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * Událost změny. `opId` je operace, kterou vyvolalo zařízení (jeho vlastní změnu pozná);
 * u „Zpět“ je `null`, protože původní `opId` zná i zařízení, které operaci provedlo.
 * @typedef {{ ownerId: string, projectIds: string[], rev: Record<string, number>,
 *   opId: string | null, clientId: string | null }} ChangeEvent
 */

/**
 * @typedef {object} Connection
 * @property {string} sessionId
 * @property {string} ownerId
 * @property {(chunk: string) => void} send
 * @property {() => void} ping
 * @property {(finalChunk?: string) => void} close
 * @property {(listener: () => void) => void} onClose
 */

export class EventHub {
  /** @type {Map<string, Set<Connection>>} */
  #bySession = new Map();
  /** @type {Map<string, Set<Connection>>} */
  #byOwner = new Map();
  #size = 0;
  #closed = false;
  /** @type {NodeJS.Timeout | null} */
  #heartbeat = null;
  /** @type {NodeJS.Timeout | null} */
  #revalidation = null;
  #revalidating = false;
  /** @type {import('mongodb').ChangeStream | null} */
  #stream = null;
  #watching = Promise.resolve();
  #outageDrop = false;
  /** @type {Map<string, Promise<void>>} */
  #chains = new Map();

  /**
   * @param {import('mongodb').Db} db
   * @param {Partial<typeof EVENT_DEFAULTS> & { log?: { warn: Function, error: Function } }} [options]
   */
  constructor(db, { log, ...options } = {}) {
    this.db = db;
    this.log = log;
    this.options = { ...EVENT_DEFAULTS, ...options };
  }

  get size() {
    return this.#size;
  }

  /** Počet spojení jednoho přihlášení (testy, diagnostika). */
  sessionSize(sessionId) {
    return this.#bySession.get(sessionId)?.size ?? 0;
  }

  /** Počet spojení všech přihlášení jednoho účtu (testy, diagnostika). */
  ownerSize(ownerId) {
    return this.#byOwner.get(ownerId)?.size ?? 0;
  }

  /**
   * Zaregistruje spojení. Synchronní, takže žádné odvolání mezi kontrolou mezí a registrací
   * nevznikne. Překročená mez = 429 dřív, než se spojení otevře.
   * @param {Connection} conn
   */
  subscribe(conn) {
    if (
      this.#closed ||
      this.#size >= this.options.maxTotal ||
      this.sessionSize(conn.sessionId) >= this.options.maxPerSession ||
      this.ownerSize(conn.ownerId) >= this.options.maxPerOwner
    ) {
      throw Object.assign(new DomainError('RATE_LIMITED', 'too many event streams'), {
        retryAfter: 5,
        limit: 'events',
      });
    }
    add(this.#bySession, conn.sessionId, conn);
    add(this.#byOwner, conn.ownerId, conn);
    this.#size += 1;
    conn.onClose(() => this.#remove(conn));
    this.#startTimers();
  }

  #remove(conn) {
    const removed = drop(this.#bySession, conn.sessionId, conn);
    drop(this.#byOwner, conn.ownerId, conn);
    if (!removed) return;
    this.#size -= 1;
    if (this.#size === 0) this.#stopTimers();
  }

  /** Po potvrzení transakce: rozešle změnu v paměti (u `changestream` to dělá stream). */
  /** @param {ChangeEvent} event */
  publish(event) {
    if (this.options.backend === 'memory') this.#fanOut(event);
  }

  /**
   * Zápis události do výstupní fronty. V transakci (`session`) se potvrdí spolu s daty.
   * @param {ChangeEvent} event
   * @param {import('mongodb').ClientSession} [session]
   */
  async record(event, session) {
    if (this.options.backend !== 'changestream') return;
    await this.db.collection('changeEvents').insertOne(
      {
        _id: randomUUID(),
        ...event,
        expiresAt: new Date(Date.now() + this.options.outboxTtlMs),
      },
      { session },
    );
  }

  /** Změna mimo transakci (trvalé smazání z koše): zápis a rozeslání; chyba nesmí shodit požadavek. */
  /** @param {ChangeEvent} event */
  async emit(event) {
    try {
      await this.record(event);
      this.publish(event);
    } catch (error) {
      this.log?.error(error, 'change event was not published');
    }
  }

  /**
   * Rozešle změnu zařízením vlastníka. Před odesláním se platnost jejich přihlášení ověří
   * (jeden dotaz): CLI mění verzi údajů účtu dřív, než smaže záznamy `sessions`, a spojení
   * odvolaného účtu nesmí dostat další změnu. Změny jednoho vlastníka jdou ve frontě, aby se
   * nepřeházely.
   */
  #fanOut(event) {
    const { ownerId } = event;
    const previous = this.#chains.get(ownerId) ?? Promise.resolve();
    const next = previous
      .then(() => this.#deliver(event))
      .catch((error) => this.log?.error(error, 'change event delivery failed'))
      .finally(() => {
        if (this.#chains.get(ownerId) === next) this.#chains.delete(ownerId);
      });
    this.#chains.set(ownerId, next);
  }

  async #deliver({ ownerId, projectIds, rev, opId, clientId }) {
    const targets = this.#byOwner.get(ownerId);
    if (!targets) return;
    const conns = [...targets];
    let live;
    try {
      live = await this.liveSessions([...new Set(conns.map((conn) => conn.sessionId))]);
    } catch (error) {
      // Platnost nejde ověřit: nic se neposílá, klient se připojí znovu (a znovu se přihlásí).
      this.log?.warn(error, 'event stream session check failed');
      for (const conn of conns) conn.close();
      return;
    }
    const chunk = frame('change', { projectIds, rev, opId, clientId });
    for (const conn of conns) {
      const allowed = live.get(conn.sessionId);
      if (allowed) conn.send(chunk);
      else conn.close(allowed === false ? PLAN_FRAME : REVOKED_FRAME);
    }
  }

  /** Odhlášení, odvolání jednoho zařízení: spojení tohoto přihlášení skončí hned. */
  revokeSession(sessionId) {
    for (const conn of [...(this.#bySession.get(sessionId) ?? [])]) conn.close(REVOKED_FRAME);
  }

  /** Změna hesla, odhlášení ostatních, smazání účtu: všechna spojení účtu (kromě `keep`). */
  revokeOwner(ownerId, keepSessionId = undefined) {
    for (const conn of [...(this.#byOwner.get(ownerId) ?? [])]) {
      if (conn.sessionId !== keepSessionId) conn.close(REVOKED_FRAME);
    }
  }

  /**
   * Která z přihlášení jsou platná: záznam existuje, nevypršel a verze údajů účtu sedí
   * (CLI mění heslo i bez mazání záznamu v jednom kroku). F1: hodnota říká, zda tarif účtu
   * živou synchronizaci dovoluje (`false` = platné přihlášení bez placeného tarifu).
   * @param {string[]} sessionIds
   * @returns {Promise<Map<string, boolean>>}
   */
  async liveSessions(sessionIds) {
    if (sessionIds.length === 0) return new Map();
    const found = await this.db
      .collection('sessions')
      .aggregate([
        { $match: { _id: { $in: sessionIds }, expiresAt: { $gt: new Date() } } },
        {
          $lookup: {
            from: 'users',
            localField: 'userId',
            foreignField: '_id',
            pipeline: [
              {
                $project: { _id: 0, credentialVersion: 1, plan: 1, planUntil: 1, trialUntil: 1 },
              },
            ],
            as: 'account',
          },
        },
        { $project: { credentialVersion: 1, account: 1 } },
      ])
      .toArray();
    const now = new Date();
    return new Map(
      found
        .filter(
          (s) =>
            s.account[0] && (s.credentialVersion ?? 0) === (s.account[0].credentialVersion ?? 0),
        )
        .map((s) => [s._id, PLANS[effectivePlan(s.account[0], now)].features.liveSync]),
    );
  }

  /**
   * Zavře spojení přihlášení, která už neplatí, a (F1) spojení účtů, jejichž tarif živou
   * synchronizaci už nemá (konec zkušební doby, změna tarifu přes CLI). Vrací, kolik přihlášení
   * odvolala (bez spojení zavřených kvůli tarifu).
   */
  async revalidate() {
    if (this.#revalidating) return 0;
    this.#revalidating = true;
    try {
      const ids = [...this.#bySession.keys()];
      const live = await this.liveSessions(ids);
      let revoked = 0;
      for (const id of ids) {
        const allowed = live.get(id);
        if (allowed) continue;
        if (allowed === false) {
          for (const conn of [...(this.#bySession.get(id) ?? [])]) conn.close(PLAN_FRAME);
          continue;
        }
        revoked += 1;
        this.revokeSession(id);
      }
      return revoked;
    } catch (error) {
      // Databáze chvíli nedostupná: spojení zůstanou, zkusí se to znovu při další kontrole.
      this.log?.warn(error, 'event stream revalidation failed');
      return 0;
    } finally {
      this.#revalidating = false;
    }
  }

  #startTimers() {
    if (this.#heartbeat) return;
    this.#heartbeat = setInterval(() => {
      for (const conns of [...this.#bySession.values()]) for (const conn of [...conns]) conn.ping();
    }, this.options.heartbeatMs);
    this.#revalidation = setInterval(() => void this.revalidate(), this.options.revalidateMs);
    this.#heartbeat.unref();
    this.#revalidation.unref();
  }

  #stopTimers() {
    clearInterval(this.#heartbeat ?? undefined);
    clearInterval(this.#revalidation ?? undefined);
    this.#heartbeat = this.#revalidation = null;
  }

  /** Spojení bez zprávy (restart serveru, výpadek change streamu): klient se připojí znovu a dotáhne data. */
  #dropAll() {
    for (const conns of [...this.#bySession.values()]) for (const conn of [...conns]) conn.close();
  }

  /** Spustí čtení change streamu (jen `changestream`); vrátí se, až je kurzor založený. */
  async start() {
    if (this.options.backend !== 'changestream') return;
    await this.#open();
    this.#watching = this.#watch();
  }

  async #open() {
    const stream = this.db.watch(
      [
        {
          $match: {
            $or: [
              { 'ns.coll': 'changeEvents', operationType: 'insert' },
              { 'ns.coll': 'sessions', operationType: 'delete' },
            ],
          },
        },
      ],
      { maxAwaitTimeMS: 500 },
    );
    // `tryNext` založí kurzor na serveru; události po tomhle okamžiku už stream nepropustí.
    const first = await stream.tryNext();
    this.#stream = stream;
    if (first) this.#handle(first);
  }

  async #watch() {
    while (!this.#closed) {
      try {
        const change = await this.#stream.tryNext();
        if (change) this.#handle(change);
        if (this.#outageDrop) {
          // Po výpadku mohly události chybět: spojení se obnoví, klient dotáhne data.
          this.#outageDrop = false;
          this.#dropAll();
        }
      } catch (error) {
        if (this.#closed) return;
        this.log?.error(error, 'event change stream failed');
        await this.#stream?.close().catch(() => {});
        this.#outageDrop = true;
        this.#dropAll();
        await this.#reopen();
      }
    }
  }

  async #reopen() {
    while (!this.#closed) {
      await new Promise((resolve) => setTimeout(resolve, 1000).unref());
      try {
        await this.#open();
        return;
      } catch (error) {
        this.log?.error(error, 'event change stream reopen failed');
      }
    }
  }

  #handle(change) {
    if (change.ns.coll === 'sessions') return this.revokeSession(change.documentKey._id);
    const { _id: _outboxId, expiresAt: _expiresAt, ...event } = change.fullDocument;
    this.#fanOut(event);
  }

  /** Ukončení aplikace: všechna spojení skončí, časovače i change stream se zavřou. */
  async close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#stopTimers();
    this.#dropAll();
    await this.#stream?.close().catch(() => {});
    await this.#watching.catch(() => {});
    await Promise.all(this.#chains.values());
  }
}

function add(map, key, value) {
  let set = map.get(key);
  if (!set) map.set(key, (set = new Set()));
  set.add(value);
}

function drop(map, key, value) {
  const set = map.get(key);
  const removed = set?.delete(value) ?? false;
  if (set?.size === 0) map.delete(key);
  return removed;
}
