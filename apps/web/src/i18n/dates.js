import { addDays, dueKind } from '@onward/domain';
import { translate } from './index.js';

/**
 * Formátování dat podle jazyka přes `Intl.DateTimeFormat`.
 *
 * Termíny jsou data bez času (`YYYY-MM-DD`), proto se formátují v UTC: „5. 12.“ musí
 * zůstat 5. 12. v každém časovém pásmu.
 */

const toUtc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

const cache = new Map();
const formatter = (locale, options) => {
  const key = `${locale}:${JSON.stringify(options)}`;
  if (!cache.has(key))
    cache.set(key, new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }));
  return cache.get(key);
};

const sameYear = (iso, today) => !today || iso.slice(0, 4) === today.slice(0, 4);

/** „12. 11.“ / „Nov 12“; v jiném roce i s rokem. */
export function shortDate(iso, locale, today) {
  return formatter(locale, {
    day: 'numeric',
    month: locale === 'cs' ? 'numeric' : 'short',
    ...(sameYear(iso, today) ? {} : { year: 'numeric' }),
  }).format(toUtc(iso));
}

/** Zkratka dne v týdnu s velkým písmenem: „Po“ / „Mon“. */
export function weekdayShort(iso, locale) {
  const text = formatter(locale, { weekday: 'short' }).format(toUtc(iso)).replace('.', '');
  return text[0].toLocaleUpperCase(locale) + text.slice(1);
}

/** Název dne v týdnu podle ISO čísla (1 = pondělí): „po“ / „pondělí“, „Mon“ / „Monday“. */
export function weekdayName(isoDay, locale, width = 'short') {
  // 7. 12. 2026 je pondělí.
  const iso = `2026-12-${String(6 + isoDay).padStart(2, '0')}`;
  const text = formatter(locale, { weekday: width }).format(toUtc(iso)).replace('.', '');
  return locale === 'cs' ? text.toLocaleLowerCase(locale) : text;
}

/** Datum s dnem v týdnu do věty (toast): „pá 11. 12.“ / „Fri, Dec 11“. */
export function weekdayDate(iso, locale, today) {
  const date = shortDate(iso, locale, today);
  const weekday = weekdayShort(iso, locale);
  return locale === 'cs' ? `${weekday.toLocaleLowerCase(locale)} ${date}` : `${weekday}, ${date}`;
}

/** Celé datum s dnem (detail úkolu): „po 16. 11. 2026“ / „Mon, Nov 16, 2026“. */
export function longDate(iso, locale) {
  return formatter(locale, {
    weekday: 'short',
    day: 'numeric',
    month: locale === 'cs' ? 'numeric' : 'short',
    year: 'numeric',
  })
    .format(toUtc(iso))
    .replace(/^(\p{L}+)\. /u, '$1 ');
}

/**
 * Popisek termínu pro štítek (vize 5.1): druh z domény (`dueKind`) + text v jazyce.
 * @returns {{ kind: ReturnType<typeof dueKind>, text: string }}
 */
export function dueLabel(due, today, locale) {
  const kind = dueKind(due, today);
  const date = shortDate(due, locale, today);
  const text = {
    overdue: () => translate(locale, 'due.overdue', { date }),
    today: () => translate(locale, 'due.today'),
    tomorrow: () => translate(locale, 'due.tomorrow'),
    week: () => `${weekdayShort(due, locale)} ${date}`,
    later: () => date,
  }[kind]();
  return { kind, text };
}

/** Nadpis dne v „Nadcházejících“: „Zítra · so 5. 12.“, „Po 7. 12.“. */
export function dayHeading(due, today, locale) {
  const date = shortDate(due, locale, today);
  const weekday = weekdayShort(due, locale);
  if (due === addDays(today, 1)) {
    // Čeština píše den uprostřed věty malým písmenem („Zítra · so 5. 12.“), angličtina ne.
    const day = locale === 'cs' ? weekday.toLocaleLowerCase(locale) : weekday;
    return `${translate(locale, 'due.tomorrow')} · ${day} ${date}`;
  }
  return `${weekday} ${date}`;
}

/** Datum z časového razítka (místní čas): „3. 11. 2026“ / „Nov 3, 2026“. */
export function formatDate(isoTimestamp, locale) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: locale === 'cs' ? 'numeric' : 'short',
    year: 'numeric',
  }).format(new Date(isoTimestamp));
}

/** Čas „10:14“ / „10:14 AM“ (místní čas). */
export function formatTime(isoTimestamp, locale) {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(isoTimestamp),
  );
}
