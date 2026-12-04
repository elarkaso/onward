import { readFileSync } from 'node:fs';

/**
 * Konfigurace z proměnných prostředí. Ve vývoji je načte `node --env-file` z `.env`.
 * @param {NodeJS.ProcessEnv} env
 */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  return {
    production,
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? (production ? '0.0.0.0' : '127.0.0.1'),
    mongoUrl: env.MONGO_URL ?? 'mongodb://localhost:27017/onward?directConnection=true',
    sessionKey: readSessionKey(env),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : production,
    logLevel: env.LOG_LEVEL ?? (production ? 'info' : 'debug'),
    /**
     * Adresy proxy, kterým API věří hlavičku `X-Forwarded-For` (formát proxy-addr:
     * IP, CIDR nebo `loopback`, `uniquelocal`; víc oddělit čárkou). V compose je před API
     * Caddy v soukromé síti Dockeru → `uniquelocal`. Bez proxy prázdné, jinak by si klient
     * IP adresu (a tím limity pokusů) vymyslel.
     */
    trustProxy: env.TRUST_PROXY || false,
    /** Pokusů o přihlášení za 15 minut pro dvojici IP + e-mail. */
    loginRateLimit: Number(env.LOGIN_RATE_LIMIT ?? 10),
    /** N11: registrace `open` (výchozí) nebo `closed` (účty jen přes CLI). */
    registration: env.REGISTRATION === 'closed' ? 'closed' : 'open',
    /** N11: je-li nastavený, registrace vyžaduje tento kód (pozvánka pro rodinu a přátele). */
    registrationCode: env.REGISTRATION_CODE || null,
    /** Registrací za hodinu z jedné IP adresy. */
    registerRateLimit: Number(env.REGISTER_RATE_LIMIT ?? 5),
  };
}

/** Klíč session cookie: soubor (Docker secret) nebo hex v proměnné. Musí mít 32 bajtů. */
function readSessionKey(env) {
  const key = env.SESSION_KEY
    ? Buffer.from(env.SESSION_KEY, 'hex')
    : readFileSync(
        env.SESSION_KEY_FILE ?? new URL('../../../secrets/session_key', import.meta.url),
      );
  if (key.length !== 32) throw new Error('Session key must be exactly 32 bytes');
  return key;
}
