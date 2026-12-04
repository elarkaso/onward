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
