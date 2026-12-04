/**
 * České texty chyb podle `code` (API i doména). Každá zpráva obsahuje řešení.
 * @type {Record<string, string>}
 */
export const ERROR_MESSAGES = {
  VALIDATION: 'Zadaná hodnota není platná. Zkontrolujte ji a zkuste to znovu.',
  UNAUTHORIZED: 'Přihlášení vypršelo. Přihlaste se prosím znovu.',
  NOT_FOUND:
    'Položka už neexistuje, možná byla smazána na jiném zařízení. Obnovte stránku a zkuste to znovu.',
  PROJECT_ARCHIVED: 'Archivovaný projekt je jen pro čtení. Obnovte ho z archivu a zkuste to znovu.',
  LAST_SECTION:
    'Projekt musí mít aspoň jeden oddíl. Nejdřív přidejte nový oddíl a potom smažte tento.',
  MOVE_INTO_SELF: 'Úkol nejde přesunout do sebe ani do vlastního pod-úkolu. Vyberte jiné místo.',
  UNDO_STALE:
    'Tuto akci už nejde vrátit, protože se data mezitím změnila. Upravte je prosím ručně.',
  RATE_LIMITED: 'Příliš mnoho pokusů za krátkou dobu. Chvíli počkejte a zkuste to znovu.',
  INTERNAL: 'Na straně serveru se něco pokazilo. Zkuste to za chvíli znovu.',
  NETWORK: 'Nepodařilo se spojit se serverem. Zkontrolujte připojení a zkuste to znovu.',
};

/** Text pro uživatele podle chyby (`ApiError`, `DomainError` i neznámá výjimka). */
export function errorMessage(error) {
  const code = error?.code;
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.INTERNAL;
}

export const TITLE_REQUIRED = 'Název je povinný. Napište aspoň jedno písmeno nebo stiskněte Esc.';
export const NAME_REQUIRED = 'Název je povinný. Napište aspoň jedno písmeno.';

/** Chyba validace názvu pro pole: česká věta s řešením, nebo `null`. */
export function nameError(value, { max = 200, label = 'Název' } = {}) {
  const trimmed = value.trim();
  if (!trimmed) return NAME_REQUIRED;
  if (trimmed.length > max) return `${label} může mít nejvýš ${max} znaků. Zkraťte ho.`;
  return null;
}
