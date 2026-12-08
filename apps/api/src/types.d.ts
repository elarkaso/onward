// TS17: typy pro kontrolu JSDoc v API: dekorace Fastify (app.js, plugins/auth.js) a dokumenty
// MongoDB.
import type { Collection, CollectionOptions, Db, MongoClient } from 'mongodb';
import type { Quotas } from './db/usage.js';
import type { EventHub } from './events/hub.js';
import type { PLANS, PlanId } from './plans.js';

declare module 'fastify' {
  interface FastifyInstance {
    mongo: { client: MongoClient; db: Db };
    /** F1: kvóty účtu podle tarifu (kvóty instance omezené tarifem). */
    quotasByPlan: Record<PlanId, Quotas>;
    /** N18: spojení SSE a rozesílání změn. */
    events: EventHub;
    /** TS48: strop současně platných přihlášení jednoho účtu (`signIn`). */
    maxSessionsPerUser: number;
    requireUser: (request: FastifyRequest) => Promise<void>;
    userLimit: (options: {
      name: string;
      max: number;
      windowMs: number;
    }) => (request: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    /** Přihlášený uživatel (nastaví `requireUser`). */
    userId?: string;
    /** Id přihlášení v kolekci `sessions` (TS7). */
    sessionId?: string;
    /** Verze přihlašovacích údajů ověřená pro tuto relaci (TS37). */
    credentialVersion?: number;
    /** F1: tarif účtu v okamžiku požadavku a jeho funkce a kvóty (nastaví `requireUser`). */
    plan?: PlanId;
    features?: (typeof PLANS)[PlanId]['features'];
    quotas?: Quotas;
  }
}

/** `users` */
interface UserDoc {
  _id: string;
  email: string;
  /** TS22: po obnově bez současných přihlašovacích údajů ho nastaví až správce. */
  passwordHash?: string;
  opSeq: number;
  credentialVersion?: number;
  /** TS6: využití účtu */
  usage?: Record<string, number>;
  /** F1: tarif (`free` / `paid`), konec placeného tarifu a zkušební doby (plans.js) */
  plan?: PlanId;
  planUntil?: Date | null;
  trialUntil?: Date | null;
}

/** `sessions` (TS7) */
interface SessionDoc {
  _id: string;
  userId: string;
  credentialVersion?: number;
  browser?: string | null;
  os?: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

/** `migrations` (TS19) */
interface MigrationDoc {
  _id: string;
  appliedAt: Date;
  durationMs?: number;
  description?: string;
}

/** Ostatní kolekce: `_id` je vždy string (UUID od klienta, `<opId>:<n>`), ne ObjectId. */
interface StoredDoc {
  _id: string;
  [field: string]: unknown;
}

declare module 'mongodb' {
  interface Db {
    collection(name: 'users', options?: CollectionOptions): Collection<UserDoc>;
    collection(name: 'sessions', options?: CollectionOptions): Collection<SessionDoc>;
    collection(name: 'migrations', options?: CollectionOptions): Collection<MigrationDoc>;
    collection(name: string, options?: CollectionOptions): Collection<StoredDoc>;
  }
}
