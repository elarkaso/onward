import { readFileSync } from 'node:fs';
import { DEFAULT_QUOTAS } from './db/usage.js';
import { EVENT_DEFAULTS } from './events/hub.js';
import { LOGIN_CLIENT_MULTIPLIER } from './http/attempts.js';

// Počítadlo limitu i databázová kvóta potřebují reprezentovat také hodnotu limit + 1.
const MAX_COUNT = Number.MAX_SAFE_INTEGER - 1;
const MAX_RETENTION_DAYS = 106_751; // nejvíc celých dnů v časové hodnotě rclone; viz backup.sh
const MEBIBYTE = 1024 * 1024;
const quotaRange = { min: 0 };
/** TS48: kolik přihlášení (zařízení) smí mít účet současně platných; nejstarší se vyřadí. */
export const DEFAULT_MAX_SESSIONS_PER_USER = 20;
/** Kolik přihlášení vrací `GET /api/auth/sessions`; strop na účet ho nesmí přesáhnout (skrytá zařízení). */
export const SESSION_LIST_LIMIT = 200;

/**
 * Konfigurace z proměnných prostředí. Ve vývoji je načte `node --env-file` z `.env`.
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const cookieMigrationUntil = env.SESSION_COOKIE_MIGRATE_UNTIL
    ? Date.parse(env.SESSION_COOKIE_MIGRATE_UNTIL)
    : 0;
  if (
    !Number.isFinite(cookieMigrationUntil) ||
    cookieMigrationUntil > Date.now() + 30 * 86_400_000
  ) {
    throw new Error('SESSION_COOKIE_MIGRATE_UNTIL must be a date at most 30 days ahead');
  }
  return {
    production,
    port: integer(env, 'PORT', 3000, { min: 0, max: 65_535 }),
    host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    cookieSecure: readCookieSecure(env.COOKIE_SECURE, production),
    cookieMigrationUntil,
    logLevel: env.LOG_LEVEL ?? (production ? 'info' : 'debug'),
    /**
     * Adresy proxy, kterým API věří hlavičku `X-Forwarded-For` (formát proxy-addr:
     * IP, CIDR nebo `loopback`, `uniquelocal`; víc oddělit čárkou). V compose je před API
     * Caddy v soukromé síti Dockeru → `uniquelocal`. Bez proxy prázdné, jinak by si klient
     * IP adresu (a tím limity pokusů) vymyslel.
     */
    trustProxy: env.TRUST_PROXY || false,
    /** Pokusů o přihlášení za 15 minut pro dvojici klient + e-mail (TS6: IPv6 po sítích /64). */
    loginRateLimit: integer(env, 'LOGIN_RATE_LIMIT', 10, {
      max: Math.floor(MAX_COUNT / LOGIN_CLIENT_MULTIPLIER),
    }),
    /**
     * N11, TS4: `closed` (výchozí, účty jen přes CLI), `open`, nebo `code` = jen s kódem
     * pozvánky (`REGISTRATION_CODE`), není-li registrace výslovně `closed`.
     */
    registration: registrationMode(env),
    registrationCode: env.REGISTRATION_CODE || null,
    /** TS5: kolik dní drží zálohy data (i smazaného účtu); bez služby `backup` neznámé. */
    backupRetentionDays: integer(env, 'BACKUP_KEEP_DAYS', null, { max: MAX_RETENTION_DAYS }),
    /** Registrací za hodinu z jedné IP adresy (IPv6 síť /64). */
    registerRateLimit: integer(env, 'REGISTER_RATE_LIMIT', 5),
    /** TS6: požadavků za minutu na přihlášeného uživatele (všechny trasy s přihlášením). */
    userRateLimit: integer(env, 'USER_RATE_LIMIT', 600),
    /** TS6: kvóty na objem dat jednoho účtu (`QUOTA_NOTES_MB`, `QUOTA_RETAINED_MB` v MiB). */
    quotas: {
      projects: integer(env, 'QUOTA_PROJECTS', DEFAULT_QUOTAS.projects, quotaRange),
      sections: integer(env, 'QUOTA_SECTIONS', DEFAULT_QUOTAS.sections, quotaRange),
      tasks: integer(env, 'QUOTA_TASKS', DEFAULT_QUOTAS.tasks, quotaRange),
      tasksPerProject: integer(
        env,
        'QUOTA_TASKS_PER_PROJECT',
        DEFAULT_QUOTAS.tasksPerProject,
        quotaRange,
      ),
      noteBytes: readMebibyteQuota('QUOTA_NOTES_MB', env.QUOTA_NOTES_MB, DEFAULT_QUOTAS.noteBytes),
      // TS46: zadržená data „Zpět“ a koše (`QUOTA_RETAINED_MB` v MiB) a potvrzení příkazů.
      retainedBytes: readMebibyteQuota(
        'QUOTA_RETAINED_MB',
        env.QUOTA_RETAINED_MB,
        DEFAULT_QUOTAS.retainedBytes,
      ),
      receipts: integer(env, 'QUOTA_RECEIPTS', DEFAULT_QUOTAS.receipts, quotaRange),
      // F3: různých štítků na účet.
      labels: integer(env, 'QUOTA_LABELS', DEFAULT_QUOTAS.labels, quotaRange),
    },
    /** TS48: přihlášení na účet; nové přihlášení nad strop vyřadí nejstarší. */
    maxSessionsPerUser: integer(env, 'MAX_SESSIONS_PER_USER', DEFAULT_MAX_SESSIONS_PER_USER, {
      max: SESSION_LIST_LIMIT,
    }),
    /**
     * N18: zdroj živých změn. `memory` (výchozí): jedna instance API, událost jde z paměti.
     * `changestream`: víc instancí API nad stejnou replica set (události přes change stream).
     */
    events: {
      backend: eventsBackend(env.EVENTS_BACKEND),
      /** TS48: souběžných spojení jednoho účtu (všechna jeho přihlášení dohromady). */
      maxPerOwner: integer(env, 'EVENTS_MAX_PER_OWNER', EVENT_DEFAULTS.maxPerOwner, {
        // Nejvýš polovina hubu: jeden účet ho nesmí zaplnit ani omylem nastaveným stropem.
        max: EVENT_DEFAULTS.maxTotal / 2,
      }),
    },
    // Chybnou konfiguraci odmítnout dřív, než se začnou číst soubory s přihlašovacími údaji.
    mongoUrl: readMongoUrl(env),
    sessionKey: readSessionKey(env),
  };
}

/**
 * Prázdná hodnota znamená výchozí. Jinak jen desítkový zápis bez znaménka,
 * mezer nebo úvodních nul (stejný význam v Node i v zálohovacím Bash skriptu).
 * @param {NodeJS.ProcessEnv} env
 * @param {string} name
 * @param {number | null} fallback
 * @param {{ min?: number, max?: number }} [range]
 */
function integer(env, name, fallback, { min = 1, max = MAX_COUNT } = {}) {
  const raw = env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  if (!/^(?:0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a decimal integer between ${min} and ${max}`);
  }
  return value;
}

function readMebibyteQuota(name, raw, fallback) {
  if (!raw) return fallback;
  // Kvóta se porovnává s celými bajty; zaokrouhlení dolů zachová význam i u zlomku MiB.
  const bytes = Math.floor(Number(raw) * MEBIBYTE);
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw) || !Number.isSafeInteger(bytes)) {
    throw new Error(`${name} must be a non-negative decimal MiB value within safe byte range`);
  }
  return bytes;
}

function eventsBackend(value) {
  if (!value) return 'memory';
  if (value !== 'memory' && value !== 'changestream') {
    throw new Error('EVENTS_BACKEND must be memory or changestream');
  }
  return value;
}

function readCookieSecure(value, fallback) {
  if (!value) return fallback;
  if (value !== 'true' && value !== 'false') throw new Error('COOKIE_SECURE must be true or false');
  return value === 'true';
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {'closed' | 'code' | 'open'}
 */
function registrationMode({ REGISTRATION: mode, REGISTRATION_CODE: code }) {
  if (mode === 'closed') return 'closed';
  if (code) return 'code';
  return mode === 'open' ? 'open' : 'closed';
}

/**
 * TS8: adresa MongoDB. Má-li uživatele a nemá heslo (`mongodb://onward@host/…`), heslo se doplní
 * ze souboru (Docker secret `MONGO_PASSWORD_FILE`, ve vývoji `secrets/mongo_api_password`),
 * takže se nedostane do proměnných prostředí ani do .env. Bez uživatele se neověřuje.
 * @param {NodeJS.ProcessEnv} env
 */
export function readMongoUrl(env = process.env) {
  const url =
    env.MONGO_URL ??
    'mongodb://onward@localhost:27017/onward?directConnection=true&authSource=admin';
  const userOnly = /^(mongodb(?:\+srv)?:\/\/[^:@/?]+)@/.exec(url);
  if (!userOnly) return url;
  const password = readFileSync(
    env.MONGO_PASSWORD_FILE ?? new URL('../../../secrets/mongo_api_password', import.meta.url),
    'utf8',
  ).trim();
  return `${userOnly[1]}:${encodeURIComponent(password)}@${url.slice(userOnly[0].length)}`;
}

/**
 * Klíče session cookie: soubor (Docker secret) nebo hex v proměnné, po 32 bajtech.
 * TS7: víc klíčů = rotace. První šifruje, ostatní jen dešifrují cookie vydané dřív
 * (`npm run secrets -- --rotate-session-key` přidá nový klíč na začátek souboru,
 * `--drop-previous-session-key` po 30 dnech starý odebere). V `SESSION_KEY` oddělit čárkou.
 * @returns {Buffer[]}
 */
function readSessionKey(env) {
  const keys = env.SESSION_KEY
    ? env.SESSION_KEY.split(',').map((hex) => Buffer.from(hex.trim(), 'hex'))
    : splitKeys(
        readFileSync(
          env.SESSION_KEY_FILE ?? new URL('../../../secrets/session_key', import.meta.url),
        ),
      );
  if (keys.some((key) => key.length !== 32)) {
    throw new Error('Session keys must be exactly 32 bytes each');
  }
  return keys;
}

function splitKeys(file) {
  if (file.length === 0 || file.length % 32 !== 0) {
    throw new Error('Session key file must contain one or more 32-byte keys');
  }
  const keys = [];
  for (let offset = 0; offset < file.length; offset += 32)
    keys.push(file.subarray(offset, offset + 32));
  return keys;
}
