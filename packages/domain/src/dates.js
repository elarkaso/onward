/**
 * Termíny jsou data bez času (`YYYY-MM-DD`). Pro výpočty je převádíme na
 * počet dní od epochy v UTC, takže na časovém pásmu ani letním čase nezáleží.
 */

const WEEKDAYS = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];

/** Dnešní datum v MÍSTNÍM čase jako `YYYY-MM-DD`. */
export function localDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const toDays = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** Posun data o `days` dní. */
export function addDays(iso, days) {
  return new Date((toDays(iso) + days) * 86_400_000).toISOString().slice(0, 10);
}

/** „12. 11.“, v jiném roce „12. 11. 2027“. */
export function shortDate(iso, today) {
  const [y, m, d] = iso.split('-').map(Number);
  const base = `${d}. ${m}.`;
  return today && today.slice(0, 4) !== iso.slice(0, 4) ? `${base} ${y}` : base;
}

/** „po 16. 11. 2026“ — den v týdnu a celé datum (detail úkolu). */
export function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()].toLowerCase();
  return `${weekday} ${d}. ${m}. ${y}`;
}

/**
 * Popisek termínu pro štítek (vize 5.1, předpoklad 6).
 * @param {string} due `YYYY-MM-DD`
 * @param {string} today `YYYY-MM-DD` (místní)
 * @returns {{ kind: 'overdue' | 'today' | 'tomorrow' | 'week' | 'later', text: string }}
 */
export function dueLabel(due, today) {
  const diff = toDays(due) - toDays(today);
  if (diff < 0) return { kind: 'overdue', text: `Po termínu · ${shortDate(due, today)}` };
  if (diff === 0) return { kind: 'today', text: 'Dnes' };
  if (diff === 1) return { kind: 'tomorrow', text: 'Zítra' };
  if (diff < 7) {
    const weekday = WEEKDAYS[new Date(toDays(due) * 86_400_000).getUTCDay()];
    return { kind: 'week', text: `${weekday} ${shortDate(due, today)}` };
  }
  return { kind: 'later', text: shortDate(due, today) };
}
