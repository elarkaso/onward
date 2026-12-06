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
 * @param {{ body?: unknown, signal?: AbortSignal }} [options]
 */
export async function request(method, path, { body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK', 'network');
  }

  if (response.status === 204) return null;
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const code = data?.code ?? (response.status === 401 ? 'UNAUTHORIZED' : 'INTERNAL');
    if (response.status === 401 && !path.startsWith('/api/auth/')) unauthorizedHandler(code);
    throw new ApiError(response.status, code, data?.detail ?? data?.title, data?.issues);
  }
  return data;
}

export const api = {
  get: (path, options) => request('GET', path, options),
  post: (path, body, options) => request('POST', path, { ...options, body }),
  patch: (path, body, options) => request('PATCH', path, { ...options, body }),
  delete: (path, options) => request('DELETE', path, options),
};
