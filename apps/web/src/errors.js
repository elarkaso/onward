import { messages } from './i18n/messages/index.js';
import { t } from './i18n/index.js';

/**
 * Texty chyb podle `code` (API i doména) v jazyce uživatele. Každá zpráva obsahuje řešení.
 * Katalog: `i18n/messages/common.js` (`error.<CODE>`, `import.reason.<REASON>`, `import.warning.<CODE>`).
 */

const known = (key) => key in messages.cs;

/** Text pro uživatele podle chyby (`ApiError`, `DomainError` i neznámá výjimka). */
export function errorMessage(error) {
  const code = error?.code;
  if (code === 'IMPORT_INVALID') {
    const key = `import.reason.${error.issues?.[0]?.reason}`;
    return t(known(key) ? key : 'import.reason.UNREADABLE');
  }
  if (code === 'QUOTA_EXCEEDED') {
    // TS46: kvóty zadržených dat (koš, Zpět, potvrzení příkazů) mají vlastní návod.
    const key = `error.QUOTA_EXCEEDED.${error.issues?.[0]?.quota}`;
    // `limit` doplňuje jen zprávy, které ho mají (`labelTasks`: nejvíc úkolů jedné změny štítku).
    if (known(key)) return t(key, { limit: error.issues?.[0]?.limit });
    // F1: limit tarifu Free má jiné řešení než limit serveru (placený tarif).
    if (error.issues?.[0]?.plan === 'free') return t('error.QUOTA_EXCEEDED.free');
  }
  return t(known(`error.${code}`) ? `error.${code}` : 'error.INTERNAL');
}

/** N2: upozornění importu (soubor jde naimportovat, ale něco se upravilo nebo vynechalo). */
export function importWarningText(warning) {
  const key = `import.warning.${warning.code}`;
  const text = t(known(key) ? key : 'import.warning.other', { value: warning.value ?? '' });
  return warning.line ? t('import.warning.line', { line: warning.line, text }) : text;
}

/**
 * Chyba validace názvu pro pole: věta s řešením, nebo `null`.
 * @param {string} value
 * @param {{ max?: number, escHint?: boolean }} [options] `escHint` = prázdné pole jde zavřít Esc
 */
export function nameError(value, { max = 200, escHint = false } = {}) {
  const trimmed = value.trim();
  if (!trimmed) return t(escHint ? 'validation.requiredEsc' : 'validation.required');
  if (trimmed.length > max) return t('validation.tooLong', { max });
  return null;
}
