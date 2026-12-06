import { createHmac, hkdfSync } from 'node:crypto';

/**
 * TS12: bezpečnostní události v logu. Každá je jeden řádek pino (JSON) s polem `event`, takže jde
 * vyfiltrovat (`docker compose logs api | grep '"event":"auth.login_failed"'`). Řádek nese
 * `reqId` požadavku (spojí ho s přístupovým logem), IP klienta a `userId`, je-li známý.
 *
 * Hesla, e-maily ani id přihlášení se nelogují. Místo e-mailu je `emailHash` (HMAC, viz níže):
 * pokusy o stejný účet jdou spojit, adresu z logu zjistit nejde.
 */

/** Události, které ukazují na útok nebo chybu (úroveň warn); ostatní jsou info. */
const WARNINGS = new Set([
  'auth.login_failed',
  'auth.register_failed',
  'auth.password_check_failed',
  'auth.session_rejected',
  'rate_limited',
  'security.cross_site',
]);

/**
 * Zapíše bezpečnostní událost do logu požadavku.
 * @param {import('fastify').FastifyRequest} request
 * @param {string} event např. `auth.login_failed`
 * @param {Record<string, unknown>} [fields]
 */
export function audit(request, event, fields = {}) {
  const level = WARNINGS.has(event) ? 'warn' : 'info';
  const who = request.userId ? { userId: request.userId } : {};
  request.log[level]({ event, ip: request.ip, ...who, ...fields }, event);
}

/**
 * Pseudonym e-mailu pro log: HMAC-SHA256 klíčem odvozeným z klíče cookie (HKDF), prvních 16 hex
 * znaků. Prostý hash by šel zvrátit slovníkem e-mailů. Po rotaci klíče cookie se pseudonymy
 * změní; pro spojení pokusů v řádu minut a hodin to nevadí.
 * @param {Buffer | Buffer[]} sessionKey klíč cookie (při rotaci pole, šifruje první)
 * @returns {(email: string) => string}
 */
export function emailHasher(sessionKey) {
  const secret = Array.isArray(sessionKey) ? sessionKey[0] : sessionKey;
  const key = Buffer.from(hkdfSync('sha256', secret, '', 'onward audit email', 32));
  return (email) =>
    createHmac('sha256', key).update(String(email).trim().toLowerCase()).digest('hex').slice(0, 16);
}
