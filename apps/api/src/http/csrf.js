import { DomainError } from '@onward/domain';
import { audit } from './audit.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * TS9: změnový požadavek (vše kromě GET/HEAD/OPTIONS) jen z vlastní stránky. Cookie
 * `SameSite=Strict` nezastaví stránku ze stejného „site“ (sousední subdoména pod sdílenou
 * doménou) ani chybu prohlížeče.
 *
 * - `Sec-Fetch-Site` (posílají všechny současné prohlížeče): jen `same-origin`, nebo `none`
 *   (požadavek zadal uživatel sám, ne stránka).
 * - Prohlížeč bez `Sec-Fetch-Site`: `Origin` musí odpovídat `Host` (za Caddy původní host,
 *   `Origin: null` z izolovaného rámu neprojde).
 * - Bez obou hlaviček nejde o požadavek z cizí stránky v prohlížeči (curl, CLI, testy).
 *
 * @param {import('fastify').FastifyRequest} request
 */
export async function rejectCrossSite(request) {
  if (SAFE_METHODS.has(request.method)) return;
  requireOwnOrigin(request);
}

/**
 * Stejná kontrola původu jako u změnových požadavků, ale pro čtení, které drží spojení
 * (N18 `GET /api/events`): cizí stránka ze stejného „site“ by s cookie jinak zabírala sloty.
 * `strict`: i při `Sec-Fetch-Site: same-origin` musí případná hlavička `Origin` sedět na `Host`.
 *
 * @param {import('fastify').FastifyRequest} request
 * @param {boolean} [strict]
 */
export function requireOwnOrigin(request, strict = false) {
  const site = request.headers['sec-fetch-site'];
  if (site !== undefined) {
    if (site !== 'same-origin' && site !== 'none') reject(request, { site });
    if (!strict) return;
  }
  const origin = request.headers.origin;
  if (origin === undefined) return;
  if (URL.parse(origin)?.host !== request.host) reject(request, { origin });
}

/** TS12: odmítnutý požadavek z cizí stránky jde do logu (hodnota hlavičky zkrácená). */
function reject(request, header) {
  const [[name, value]] = Object.entries(header);
  audit(request, 'security.cross_site', { [name]: String(value).slice(0, 200) });
  throw new DomainError('CROSS_SITE', `${name}: ${value}`);
}
