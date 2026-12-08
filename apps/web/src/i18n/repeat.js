import { normalizeRepeat } from '@onward/domain';
import { weekdayName } from './dates.js';
import { translate } from './index.js';

const WORKDAYS = '1,2,3,4,5';

/** Dny týdne do věty: „po a pá“ / „Mon, Wed, and Fri“. */
function dayList(weekdays, locale) {
  const names = weekdays.map((day) => weekdayName(day, locale));
  // Čeština v seznamu vkládá nezlomitelné mezery; v souhrnu stačí obyčejné.
  return new Intl.ListFormat(locale, { type: 'conjunction', style: 'long' })
    .format(names)
    .replace(/\u00a0/g, ' ');
}

/**
 * Čitelný souhrn pravidla opakování: „Každý týden v po a pá“, „Každé 3 dny od dokončení“,
 * „Každý měsíc 31.“. `due` doplní chybějící dny týdne / den v měsíci, jako to dělá doména.
 * @param {NonNullable<import('@onward/domain').Task['repeat']>} repeat
 * @param {'cs' | 'en'} locale
 * @param {string | null} [due]
 */
export function repeatSummary(repeat, locale, due = null) {
  const rule = due ? normalizeRepeat(repeat, due) : repeat;
  const { unit, interval } = rule;
  let text = translate(locale, `repeat.every.${unit}`, { count: interval });
  if (unit === 'week' && rule.weekdays) {
    text =
      interval === 1 && rule.weekdays.join() === WORKDAYS
        ? translate(locale, 'repeat.weekdaysOnly')
        : translate(locale, 'repeat.onDays', {
            base: text,
            days: dayList(rule.weekdays, locale),
          });
  } else if (unit === 'month' && rule.monthDay) {
    text = translate(locale, 'repeat.onMonthDay', { base: text, day: rule.monthDay });
  }
  return rule.from === 'done' ? translate(locale, 'repeat.fromDone', { base: text }) : text;
}
