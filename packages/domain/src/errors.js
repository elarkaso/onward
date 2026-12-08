/**
 * Kódy doménových chyb. API je převádí na HTTP stav (viz `HTTP_STATUS`),
 * frontend podle nich skládá české texty.
 */
export const ERROR_CODES = /** @type {const} */ ({
  VALIDATION: 'VALIDATION',
  UNAUTHORIZED: 'UNAUTHORIZED',
  // TS3: cookie byla platná, ale přihlášení odvolala změna hesla, „Odhlásit ostatní zařízení“
  // nebo smazání účtu (na rozdíl od chybějící nebo vypršelé cookie = UNAUTHORIZED).
  SESSION_REVOKED: 'SESSION_REVOKED',
  NOT_FOUND: 'NOT_FOUND',
  PROJECT_ARCHIVED: 'PROJECT_ARCHIVED',
  LAST_SECTION: 'LAST_SECTION',
  MOVE_INTO_SELF: 'MOVE_INTO_SELF',
  UNDO_STALE: 'UNDO_STALE',
  IMPORT_INVALID: 'IMPORT_INVALID',
  TRASH_CONFLICT: 'TRASH_CONFLICT',
  TRASH_TARGET_MISSING: 'TRASH_TARGET_MISSING',
  // N16: archivovaný oddíl je jen pro čtení
  SECTION_ARCHIVED: 'SECTION_ARCHIVED',
  // N11: účty
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  REGISTRATION_CLOSED: 'REGISTRATION_CLOSED',
  INVALID_CODE: 'INVALID_CODE',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  // TS4: nové heslo je mezi nejčastějšími hesly z úniků nebo je to e-mail účtu.
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  RATE_LIMITED: 'RATE_LIMITED',
  // TS6: účet dosáhl kvóty serveru (projekty, oddíly, úkoly, úkoly v projektu, poznámky).
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  // F1: funkce patří jen placenému tarifu (`issues[0].feature`).
  PLAN_REQUIRED: 'PLAN_REQUIRED',
  // TS9: změnový požadavek z cizího webu (Sec-Fetch-Site / Origin).
  CROSS_SITE: 'CROSS_SITE',
  COMMAND_EXPIRED: 'COMMAND_EXPIRED',
  COMMAND_KEY_CONFLICT: 'COMMAND_KEY_CONFLICT',
  // TS47: čtení přesáhlo časový limit databáze (`maxTimeMS`); klient to může za chvíli zkusit znovu.
  QUERY_TIMEOUT: 'QUERY_TIMEOUT',
});

/** @type {Record<string, number>} */
export const HTTP_STATUS = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  SESSION_REVOKED: 401,
  NOT_FOUND: 404,
  PROJECT_ARCHIVED: 409,
  LAST_SECTION: 409,
  MOVE_INTO_SELF: 409,
  UNDO_STALE: 409,
  IMPORT_INVALID: 400,
  TRASH_CONFLICT: 409,
  TRASH_TARGET_MISSING: 409,
  SECTION_ARCHIVED: 409,
  EMAIL_TAKEN: 409,
  REGISTRATION_CLOSED: 403,
  INVALID_CODE: 403,
  // Ne 401: špatné současné heslo u přihlášeného uživatele ho nesmí odhlásit.
  WRONG_PASSWORD: 403,
  WEAK_PASSWORD: 400,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 403,
  PLAN_REQUIRED: 403,
  CROSS_SITE: 403,
  COMMAND_EXPIRED: 409,
  COMMAND_KEY_CONFLICT: 409,
  QUERY_TIMEOUT: 503,
};

/** Porušení doménového pravidla. Nese strojově čitelný `code`. */
export class DomainError extends Error {
  /**
   * @param {keyof typeof ERROR_CODES} code
   * @param {string} [detail] technický popis pro log, uživateli se neukazuje
   * @param {unknown} [issues] podrobnosti validace
   */
  constructor(code, detail, issues) {
    super(detail ?? code);
    this.name = 'DomainError';
    this.code = code;
    this.issues = issues;
  }
}
