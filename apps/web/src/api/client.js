// N18: odpověď SSE může předběhnout odpověď HTTP i její opId. ID žije jen v této kartě.
const liveClientId = crypto.randomUUID();
const ownOperations = new Set();
const MAX_OWN_OPERATIONS = 128;

/** @param {{ clientId?: string | null, opId?: string | null }} change */
export function isOwnChange({ clientId, opId }) {
  return clientId === liveClientId || (clientId == null && ownOperations.has(opId));
}

function rememberOperation(opId) {
  if (typeof opId !== 'string') return;
  ownOperations.add(opId);
  if (ownOperations.size > MAX_OWN_OPERATIONS) {
    ownOperations.delete(ownOperations.values().next().value);
  }
}

/** Chyba HTTP API (problem+json). `code` je strojový kód z kontraktu, `status` HTTP stav. */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} [message]
   * @param {unknown[]} [issues] podrobnosti z problem+json (validace, důvod chyby importu)
   */
  constructor(status, code, message, issues) {
    super(message ?? code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

/** Retry-After: sekundy nebo HTTP datum; výsledek má jednotku milisekundy. */
function retryAfterMs(value) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? 0 : Math.max(0, Math.min(ms, 2_147_483_647));
}
/** @type {(code: string) => void} */
let unauthorizedHandler = () => {};

/**
 * Zaregistruje reakci na 401 mimo `/api/auth/*` (dostane `code`: `UNAUTHORIZED` / `SESSION_REVOKED`).
 * @param {(code: string) => void} handler
 */
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

/**
 * @param {string} method
 * @param {string} path
 * @param {{ body?: unknown, signal?: AbortSignal, requestId?: string, contentType?: string }} [options]
 */
export async function request(
  method,
  path,
  { body, signal, requestId, contentType = 'application/json' } = {},
) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body === undefined ? {} : { 'content-type': contentType }),
        ...(requestId ? { 'idempotency-key': requestId } : {}),
        ...(method === 'GET' ? {} : { 'x-onward-client-id': liveClientId }),
      },
      body:
        contentType === 'application/json' ? JSON.stringify(body) : /** @type {BodyInit} */ (body),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'network');
  }

  if (response.status === 204 && !requestId) return null;
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const code = data?.code ?? (response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL');
    if (response.status === 401 && !path.startsWith('/api/auth/')) unauthorizedHandler(code);
    throw Object.assign(
      new ApiError(response.status, code, data?.detail ?? data?.title, data?.issues),
      {
        retryAfterMs: retryAfterMs(response.headers.get('retry-after')),
      },
    );
  }
  // Spojení může zmizet až po úspěšném zápisu a přijetí hlaviček, ale před přečtením JSON.
  if (requestId && (!data || typeof data.changes !== 'object' || !data.changes)) {
    throw new ApiError(0, 'NETWORK', 'command response incomplete');
  }
  if (method !== 'GET' && !data?.replayed) rememberOperation(data?.opId);
  return data;
}

export const api = {
  get: (path, options) => request('GET', path, options),
  post: (path, body, options) => request('POST', path, { ...options, body }),
  patch: (path, body, options) => request('PATCH', path, { ...options, body }),
  delete: (path, options) => request('DELETE', path, options),
};
