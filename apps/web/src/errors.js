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
  TRASH_CONFLICT:
    'Položka už mezi daty je (byla obnovena jinak, třeba tlačítkem Zpět). Koš se aktualizoval.',
  TRASH_TARGET_MISSING:
    'Projekt, do kterého položka patřila, je smazaný. Obnovte z koše nejdřív projekt.',
};

/** N2: proč nejde soubor importovat (`IMPORT_INVALID` + `issues[0].reason`). */
export const IMPORT_REASONS = {
  EMPTY: 'Soubor neobsahuje žádné projekty ani úkoly. Vyberte jiný soubor.',
  TOO_LARGE:
    'Soubor je příliš velký (nejvýš 200 projektů a 5 000 úkolů). Rozdělte ho na menší části.',
  TOO_LARGE_FILE: 'Soubor je větší než 10 MB. Rozdělte ho na menší části.',
  NOT_ONWARD_EXPORT: 'Tento JSON není záloha z Onwardu. Pro import z jiné aplikace použijte CSV.',
  INVALID_JSON:
    'Záloha je poškozená nebo ručně upravená do neplatné podoby. Použijte původní soubor.',
  BROKEN_REFERENCE:
    'Záloha obsahuje neplatné vazby mezi projekty, oddíly a úkoly. Použijte původní soubor.',
  NO_TITLE_COLUMN:
    'CSV nemá sloupec s názvem úkolu (např. CONTENT, Title nebo Název). Doplňte hlavičku a zkuste to znovu.',
  UNREADABLE: 'Soubor nejde přečíst. Vyberte soubor JSON nebo CSV v kódování UTF-8.',
  UNSUPPORTED: 'Podporované jsou soubory .json (záloha Onwardu) a .csv. Vyberte jiný soubor.',
};

/** Text pro uživatele podle chyby (`ApiError`, `DomainError` i neznámá výjimka). */
export function errorMessage(error) {
  const code = error?.code;
  if (code === 'IMPORT_INVALID') {
    return IMPORT_REASONS[error.issues?.[0]?.reason] ?? IMPORT_REASONS.UNREADABLE;
  }
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.INTERNAL;
}

/** N2: upozornění importu (soubor jde naimportovat, ale něco se upravilo nebo vynechalo). */
const IMPORT_WARNINGS = {
  TEXT_TRUNCATED: () => 'Příliš dlouhý text byl zkrácen.',
  TITLE_EMPTY_SKIPPED: () => 'Řádek bez názvu byl vynechán.',
  TITLE_EMPTY_RENAMED: () => 'Úkol bez názvu dostal název „Bez názvu“.',
  NOTE_WITHOUT_TASK: () => 'Poznámka bez úkolu nad ní byla vynechána.',
  UNKNOWN_TYPE: (v) => `Neznámý typ řádku „${v}“, řádek byl vynechán.`,
  PRIORITY_IGNORED: (v) => `Prioritě „${v}“ nerozumíme, úkol je bez priority.`,
  DATE_IGNORED: (v) =>
    `Termínu „${v}“ nerozumíme (použijte RRRR-MM-DD nebo D. M. RRRR), úkol je bez termínu.`,
  INDENT_FIXED: () => 'Zanoření přeskočilo úroveň, úkol byl zařazen o úroveň výš.',
  DONE_CASCADED: (v) => `„${v}“ je pod hotovým úkolem, proto je také hotový.`,
};

/** @param {{ code: string, line?: number, value?: string }} warning */
export function importWarningText(warning) {
  const text = IMPORT_WARNINGS[warning.code]?.(warning.value ?? '') ?? 'Část dat byla upravena.';
  return warning.line ? `Řádek ${warning.line}: ${text}` : text;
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
