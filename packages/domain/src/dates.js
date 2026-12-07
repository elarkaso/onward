/**
 * Termíny jsou data bez času (`YYYY-MM-DD`). Pro výpočty je převádíme na
 * počet dní od epochy v UTC, takže na časovém pásmu ani letním čase nezáleží.
 * Formátování pro uživatele (názvy dnů, měsíců) je na frontendu (`apps/web/src/i18n/dates.js`).
 */

/** Dnešní datum v MÍSTNÍM čase jako `YYYY-MM-DD`. */
export function localDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Kolik milisekund zbývá do nejbližší MÍSTNÍ půlnoci (začátek dalšího kalendářního dne).
 * Půlnoc se skládá z místních složek data, takže den s letním časem (23 nebo 25 hodin) vyjde správně.
 * @param {Date} [date]
 */
export function msUntilNextLocalDay(date = new Date()) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return next.getTime() - date.getTime();
}

const toDays = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** Posun data o `days` dní. */
export function addDays(iso, days) {
  return new Date((toDays(iso) + days) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Druh termínu vůči dnešku. Text („Dnes“, „Po termínu · 12. 11.“, „Today“…) skládá
 * frontend podle jazyka (N8); doména zůstává bez textů.
 * @param {string} due `YYYY-MM-DD`
 * @param {string} today `YYYY-MM-DD` (místní)
 * @returns {'overdue' | 'today' | 'tomorrow' | 'week' | 'later'}
 */
export function dueKind(due, today) {
  const diff = toDays(due) - toDays(today);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff < 7) return 'week';
  return 'later';
}
