import { readFileSync } from 'node:fs';
import { DEFAULT_QUOTAS } from './db/usage.js';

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
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    mongoUrl: readMongoUrl(env),
    sessionKey: readSessionKey(env),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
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
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT ?? 10),
    /**
     * N11, TS4: `closed` (výchozí, účty jen přes CLI), `open`, nebo `code` = jen s kódem
     * pozvánky (`REGISTRATION_CODE`), není-li registrace výslovně `closed`.
     */
    registration: registrationMode(env),
    registrationCode: env.REGISTRATION_CODE || null,
    /** TS5: kolik dní drží zálohy data (i smazaného účtu); bez služby `backup` neznámé. */
    backupRetentionDays: env.BACKUP_KEEP_DAYS ? Number(env.BACKUP_KEEP_DAYS) : null,
    /** Registrací za hodinu z jedné IP adresy (IPv6 síť /64). */
    registerRateLimit: Number(env.REGISTER_RATE_LIMIT ?? 5),
    /** TS6: požadavků za minutu na přihlášeného uživatele (všechny trasy s přihlášením). */
    userRateLimit: number(env.USER_RATE_LIMIT, 600),
    /** TS6: kvóty na objem dat jednoho účtu (`QUOTA_NOTES_MB` v MiB). */
    quotas: {
      projects: number(env.QUOTA_PROJECTS, DEFAULT_QUOTAS.projects),
      sections: number(env.QUOTA_SECTIONS, DEFAULT_QUOTAS.sections),
      tasks: number(env.QUOTA_TASKS, DEFAULT_QUOTAS.tasks),
      tasksPerProject: number(env.QUOTA_TASKS_PER_PROJECT, DEFAULT_QUOTAS.tasksPerProject),
      noteBytes: number(env.QUOTA_NOTES_MB, DEFAULT_QUOTAS.noteBytes / 1024 / 1024) * 1024 * 1024,
    },
  };
}

/** Číslo z proměnné; prázdná hodnota (`${QUOTA_TASKS:-}` v compose) = výchozí. */
const number = (value, fallback) => (value ? Number(value) : fallback);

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
