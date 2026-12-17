import { z } from 'zod';

/**
 * F3: štítky úkolů. Štítek je jedno slovo bez mezer (písmena, číslice, `_`, `-`), ukládá se
 * malými písmeny a v NFC, takže „Práce“, „práce“ i „@PRÁCE“ jsou jeden štítek a filtr na něj je
 * prostá shoda v indexu. Úkol nese seznam názvů (`labels`, abecedně, bez duplicit); samostatná
 * kolekce štítků není, seznam štítků účtu skládá API z úkolů.
 *
 * - `length`: nejdelší štítek (znaků),
 * - `perTask`: nejvíc štítků na jednom úkolu,
 * - `renameTasks`: nejvíc úkolů, které změní jedno přejmenování nebo smazání štítku (jedna
 *   transakce a jedna operace pro „Zpět“, stejně jako kvóta úkolů v projektu).
 * Počet různých štítků účtu omezuje kvóta `labels` (TS6, apps/api).
 */
export const LABEL_LIMITS = { length: 40, perTask: 10, renameTasks: 5_000 };

const LABEL_PATTERN = /^[\p{L}\p{M}\p{N}_-]+$/u;

/**
 * Text → název štítku (bez `@`, malými písmeny), nebo `null`, když štítkem být nemůže.
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeLabel(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/^@/, '').normalize('NFC').toLocaleLowerCase('cs');
  return text.length <= LABEL_LIMITS.length && LABEL_PATTERN.test(text) ? text : null;
}

const collator = new Intl.Collator('cs');

/** Abecední pořadí štítků (seznamy, úkol). */
export const compareLabels = (a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * Seznam štítků úkolu: bez duplicit, abecedně.
 * @param {Iterable<string>} labels už normalizované
 */
export const sortLabels = (labels) => [...new Set(labels)].sort(compareLabels);

/** Jeden štítek ve vstupu příkazu (normalizuje se). */
export const labelSchema = z.string().transform((value, ctx) => {
  const label = normalizeLabel(value);
  if (label === null) {
    ctx.addIssue({ code: 'custom', message: 'Invalid label' });
    return z.NEVER;
  }
  return label;
});

/** Štítky úkolu ve vstupu příkazu: nejvýš `perTask`, výsledek bez duplicit a abecedně. */
export const labelsSchema = z.array(labelSchema).max(LABEL_LIMITS.perTask).transform(sortLabels);

/** `@štítek` jako samostatné slovo (ne „jan@firma.cz“). */
const LABEL_TOKEN = /(^|\s)@([^\s@]+)(?=\s|$)/gu;

/**
 * Vyjme z textu slova `@štítek` (rychlé zadání, název z Todoistu). Slovo, které štítkem být
 * nemůže (`@`, `@a,b`), i štítky nad limit `perTask` zůstanou v textu.
 * @param {string} text
 * @returns {{ text: string, labels: string[], tokens: string[] }} `text` bez vyjmutých slov
 *   (mezery kolem nich sloučené), `labels` v pořadí z textu bez duplicit, `tokens` vyjmutá slova
 */
export function splitLabels(text) {
  /** @type {string[]} */
  const labels = [];
  /** @type {string[]} */
  const tokens = [];
  const rest = text.replace(LABEL_TOKEN, (match, lead, name) => {
    const label = normalizeLabel(name);
    if (label === null || (!labels.includes(label) && labels.length >= LABEL_LIMITS.perTask)) {
      return match;
    }
    if (!labels.includes(label)) labels.push(label);
    tokens.push(`@${name}`);
    return lead;
  });
  if (tokens.length === 0) return { text, labels, tokens };
  return { text: rest.replace(/\s{2,}/g, ' ').trim(), labels, tokens };
}

/**
 * Štítky z importu: neplatné se vynechají s upozorněním `LABEL_IGNORED`, nad limit `perTask`
 * s `LABELS_TRUNCATED`. Úkol se naimportuje vždy.
 * @param {unknown} value
 * @param {(code: string) => void} warn
 * @returns {string[]}
 */
export function cleanLabels(value, warn) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    warn('LABEL_IGNORED');
    return [];
  }
  const labels = [];
  for (const item of value) {
    const label = normalizeLabel(item);
    if (label === null) warn('LABEL_IGNORED');
    else if (!labels.includes(label)) labels.push(label);
  }
  if (labels.length > LABEL_LIMITS.perTask) {
    warn('LABELS_TRUNCATED');
    labels.length = LABEL_LIMITS.perTask;
  }
  return sortLabels(labels);
}

/**
 * F3: změna štítku na úkolu (`label.rename`, `label.delete`). `null` = štítek odebrat.
 * @param {string[]} labels
 * @param {string} name
 * @param {string | null} replacement
 */
export function replaceLabel(labels, name, replacement) {
  const rest = labels.filter((label) => label !== name);
  return sortLabels(replacement === null ? rest : [...rest, replacement]);
}

/**
 * Hledání (F3): filtr termínu. `overdue` = po termínu, `today` = dnes, `week` = dnes a dalších
 * 6 dní, `none` = bez termínu. Den určuje místní dnešek klienta.
 */
export const SEARCH_DUE_FILTERS = /** @type {const} */ (['overdue', 'today', 'week', 'none']);
