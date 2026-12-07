// TS17: typy pro kontrolu JSDoc v API: dekorace Fastify (app.js, plugins/auth.js) a dokumenty
// MongoDB.
import type { Collection, CollectionOptions, Db, MongoClient } from 'mongodb';
import type { DEFAULT_QUOTAS } from './db/usage.js';
import type { EventHub } from './events/hub.js';

declare module 'fastify' {
  interface FastifyInstance {
    mongo: { client: MongoClient; db: Db };
    quotas: typeof DEFAULT_QUOTAS;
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
  }
}

/** `users` */
interface UserDoc {
  _id: string;
  email: string;
  /** TS22: po obnově bez současných přihlašovacích údajů ho nastaví až správce. */
  passwordHash?: string;
  opSeq: number;
  /** N11, přechod na TS7: verze přihlášení starších cookie */
  sessionVersion?: number;
  credentialVersion?: number;
  legacySessionsDisabled?: boolean;
  /** TS6: využití účtu */
  usage?: Record<string, number>;
  createdAt: Date;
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
