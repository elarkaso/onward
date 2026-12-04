/**
 * Kódy doménových chyb. API je převádí na HTTP stav (viz `HTTP_STATUS`),
 * frontend podle nich skládá české texty.
 */
export const ERROR_CODES = /** @type {const} */ ({
  VALIDATION: 'VALIDATION',
  UNAUTHORIZED: 'UNAUTHORIZED',
  NOT_FOUND: 'NOT_FOUND',
  PROJECT_ARCHIVED: 'PROJECT_ARCHIVED',
  LAST_SECTION: 'LAST_SECTION',
  MOVE_INTO_SELF: 'MOVE_INTO_SELF',
  UNDO_STALE: 'UNDO_STALE',
  IMPORT_INVALID: 'IMPORT_INVALID',
  TRASH_CONFLICT: 'TRASH_CONFLICT',
  TRASH_TARGET_MISSING: 'TRASH_TARGET_MISSING',
  // N11: účty
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  REGISTRATION_CLOSED: 'REGISTRATION_CLOSED',
  INVALID_CODE: 'INVALID_CODE',
  WRONG_PASSWORD: 'WRONG_PASSWORD',
  RATE_LIMITED: 'RATE_LIMITED',
});

/** @type {Record<string, number>} */
export const HTTP_STATUS = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  PROJECT_ARCHIVED: 409,
  LAST_SECTION: 409,
  MOVE_INTO_SELF: 409,
  UNDO_STALE: 409,
  IMPORT_INVALID: 400,
  TRASH_CONFLICT: 409,
  TRASH_TARGET_MISSING: 409,
  EMAIL_TAKEN: 409,
  REGISTRATION_CLOSED: 403,
  INVALID_CODE: 403,
  // Ne 401: špatné současné heslo u přihlášeného uživatele ho nesmí odhlásit.
  WRONG_PASSWORD: 403,
  RATE_LIMITED: 429,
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
