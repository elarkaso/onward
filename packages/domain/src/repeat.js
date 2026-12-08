import { z } from 'zod';
import { addDays } from './dates.js';

/**
 * F2: opakované úkoly. Pravidlo leží v úkolu (`task.repeat`) a dokončení úkolu s pravidlem
 * posune termín na další výskyt; úkol zůstane otevřený (`completeTask`).
 *
 * Tvar pravidla:
 * - `unit`: `day` (denně, každých N dní), `week` (týdně ve vybrané dny), `month` (měsíčně),
 * - `interval`: každý kolikátý den / týden / měsíc,
 * - `weekdays`: jen `week`, dny ISO (1 = pondělí … 7 = neděle), seřazené,
 * - `monthDay`: jen `month`, den v měsíci (1–31). Kratší měsíc dostane svůj poslední den a další
 *   výskyt se vrátí na `monthDay` (31. 1. → 28. 2. → 31. 3.),
 * - `from`: `due` = počítá se od termínu, `done` = od dne dokončení.
 *
 * Opakovaný úkol má vždy termín (I11): bez termínu by nebylo od čeho počítat. Pravidlo bez
 * `weekdays` / `monthDay` doplní `normalizeRepeat` z termínu.
 *
 * Termíny jsou data bez času, počítá se v celých dnech UTC (dates.js): přechod na letní čas ani
 * časové pásmo výsledek nemění. „Dnes“ posílá klient (místní datum zařízení).
 */

export const REPEAT_UNITS = /** @type {const} */ (['day', 'week', 'month']);
export const REPEAT_FROM = /** @type {const} */ (['due', 'done']);
/** Největší interval podle jednotky (rok dopředu). */
export const REPEAT_MAX_INTERVAL = { day: 365, week: 52, month: 12 };

/**
 * @typedef {{ unit: 'day' | 'week' | 'month', interval: number, weekdays?: number[],
 *   monthDay?: number, from: 'due' | 'done' }} Repeat
 */

const weekdaySchema = z.number().int().min(1).max(7);

export const repeatSchema = z
  .object({
    unit: z.enum(REPEAT_UNITS),
    interval: z.number().int().min(1).default(1),
    weekdays: z.array(weekdaySchema).min(1).max(7).optional(),
    monthDay: z.number().int().min(1).max(31).optional(),
    from: z.enum(REPEAT_FROM).default('due'),
  })
  .strict()
  .refine((r) => r.interval <= REPEAT_MAX_INTERVAL[r.unit], {
    message: 'Interval too long',
    path: ['interval'],
  })
  .refine((r) => r.unit === 'week' || r.weekdays === undefined, {
    message: 'Weekdays only for weekly repeat',
    path: ['weekdays'],
  })
  .refine((r) => r.unit === 'month' || r.monthDay === undefined, {
    message: 'Day of month only for monthly repeat',
    path: ['monthDay'],
  })
  .transform((r) =>
    r.weekdays ? { ...r, weekdays: [...new Set(r.weekdays)].sort((a, b) => a - b) } : r,
  );

/** Pravidlo, nebo `null` = neopakuje se. */
export const repeatInputSchema = repeatSchema.nullable();

const parts = (iso) => iso.split('-').map(Number);
const isoDate = (y, m, d) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Den v týdnu podle ISO (1 = pondělí … 7 = neděle). */
export function isoWeekday(iso) {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

/**
 * Doplní pravidlo podle termínu: týdně bez dnů = den v týdnu termínu, měsíčně bez dne = den
 * termínu. Pravidlo bez termínu nemá smysl (I11), proto `due` je povinné.
 * @param {Repeat} repeat
 * @param {string} due
 * @returns {Repeat}
 */
export function normalizeRepeat(repeat, due) {
  if (repeat.unit === 'week' && !repeat.weekdays) return { ...repeat, weekdays: [isoWeekday(due)] };
  if (repeat.unit === 'month' && !repeat.monthDay) return { ...repeat, monthDay: parts(due)[2] };
  return repeat;
}

/**
 * Jeden krok pravidla po dni `base` (vždy později než `base`).
 * @param {Repeat} repeat
 * @param {string} base
 * @param {number} [monthDay] den v měsíci pro `month` (jinak den z `base`)
 */
function step(repeat, base, monthDay) {
  const { unit, interval } = repeat;
  if (unit === 'day') return addDays(base, interval);
  if (unit === 'week') {
    const days = repeat.weekdays ?? [isoWeekday(base)];
    const current = isoWeekday(base);
    const later = days.find((day) => day > current);
    if (later) return addDays(base, later - current);
    const monday = addDays(base, 1 - current);
    return addDays(monday, 7 * interval + days[0] - 1);
  }
  const [y, m, d] = parts(base);
  const index = y * 12 + (m - 1) + interval;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return isoDate(year, month, Math.min(monthDay ?? d, daysInMonth(year, month)));
}

/**
 * Termín dalšího výskytu po dokončení v den `today`.
 * - `from: 'due'`: krok od termínu; zmeškané výskyty se přeskočí, výsledek je vždy po `today`.
 * - `from: 'done'`: krok od dne dokončení (měsíčně: stejný den v měsíci jako dokončení).
 * @param {Repeat} repeat
 * @param {string | null} due současný termín
 * @param {string} today místní datum dokončení
 * @returns {string}
 */
export function nextDue(repeat, due, today) {
  if (repeat.from === 'done' || !due) return step(repeat, today);
  if (repeat.unit === 'day' && due < today) {
    // Bez cyklu: kolik celých intervalů uplynulo do dneška.
    const gap = (Date.parse(today) - Date.parse(due)) / 86_400_000;
    return addDays(due, (Math.floor(gap / repeat.interval) + 1) * repeat.interval);
  }
  let next = step(repeat, due, repeat.monthDay);
  // Týdny a měsíce: nejvýš ~520 / 120 kroků na deset let zpoždění.
  while (next <= today) next = step(repeat, next, repeat.monthDay);
  return next;
}

/**
 * První termín nového pravidla zadaného bez data (rychlé zadání, import „every monday“):
 * nejbližší výskyt dnes nebo později.
 * @param {Repeat} repeat
 * @param {string} today
 */
export function firstDue(repeat, today) {
  if (repeat.unit === 'week' && repeat.weekdays) {
    const current = isoWeekday(today);
    const day = repeat.weekdays.find((d) => d >= current) ?? repeat.weekdays[0] + 7;
    return addDays(today, day - current);
  }
  if (repeat.unit === 'month' && repeat.monthDay) {
    const [y, m, d] = parts(today);
    const day = Math.min(repeat.monthDay, daysInMonth(y, m));
    if (day >= d) return isoDate(y, m, day);
    return step({ ...repeat, interval: 1 }, isoDate(y, m, 1), repeat.monthDay);
  }
  return today;
}

// ---------- zápis slovy (rychlé zadání, CSV) ----------

const WEEKDAY_WORDS = {
  pondeli: 1,
  utery: 2,
  streda: 3,
  stredu: 3,
  ctvrtek: 4,
  patek: 5,
  sobota: 6,
  sobotu: 6,
  nedele: 0,
  nedeli: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  sunday: 0,
  sun: 0,
};
const EN_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** „každý / každá / každé / každých / každou“ a „every“ (bez diakritiky). */
const EVERY = new Set(['kazdy', 'kazda', 'kazde', 'kazdych', 'kazdou', 'every']);
const UNIT_WORDS = {
  den: 'day',
  dny: 'day',
  dni: 'day',
  dnu: 'day',
  day: 'day',
  days: 'day',
  tyden: 'week',
  tydny: 'week',
  tydnu: 'week',
  week: 'week',
  weeks: 'week',
  mesic: 'month',
  mesice: 'month',
  mesicu: 'month',
  month: 'month',
  months: 'month',
};
const ADVERBS = {
  denne: { unit: 'day', interval: 1 },
  daily: { unit: 'day', interval: 1 },
  obden: { unit: 'day', interval: 2 },
  tydne: { unit: 'week', interval: 1 },
  weekly: { unit: 'week', interval: 1 },
  mesicne: { unit: 'month', interval: 1 },
  monthly: { unit: 'month', interval: 1 },
};
const ORDINAL_TWO = new Set(['druhy', 'druhou', 'druhe', 'other']);
const WORKDAYS = [1, 2, 3, 4, 5];
const FROM_DONE_SUFFIXES = [
  ['po', 'dokonceni'],
  ['after', 'completion'],
  ['after', 'done'],
];

/**
 * Pravidlo z normalizovaných slov (malá písmena bez diakritiky), nebo `null`.
 * Rozumí např. „každý pátek“, „každé pondělí a čtvrtek“, „každé 3 dny“, „denně“, „obden“,
 * „každý druhý týden“, „pracovní dny“, „každý měsíc po dokončení“, „every day“, „every! week“,
 * „every 2 weeks on mon, fri“, „every month on day 31“, „every weekday“, „every other day“.
 * @param {string[]} words
 * @returns {Repeat | null}
 */
export function repeatFromWords(words) {
  let list = words.map((w) => w.replace(/,$/, '')).filter(Boolean);
  let from = /** @type {'due' | 'done'} */ ('due');
  for (const suffix of FROM_DONE_SUFFIXES) {
    if (list.length > suffix.length && suffix.every((w, i) => list.at(i - suffix.length) === w)) {
      list = list.slice(0, -suffix.length);
      from = 'done';
    }
  }
  if (list[0] === 'every!') {
    list = ['every', ...list.slice(1)];
    from = 'done';
  }
  const rule = ruleFromWords(list);
  return rule ? (repeatSchema.safeParse({ ...rule, from }).data ?? null) : null;
}

function ruleFromWords(list) {
  if (list.length === 1 && ADVERBS[list[0]]) return ADVERBS[list[0]];
  if (list.join(' ') === 'pracovni dny' || list.join(' ') === 'every weekday') {
    return { unit: 'week', interval: 1, weekdays: WORKDAYS };
  }
  if (!EVERY.has(list[0])) return null;
  const rest = list.slice(1);
  if (rest.join(' ') === 'pracovni den') return { unit: 'week', interval: 1, weekdays: WORKDAYS };

  let interval = 1;
  let i = 0;
  if (/^\d{1,3}$/.test(rest[0] ?? '')) {
    interval = Number(rest[0]);
    i = 1;
  } else if (ORDINAL_TWO.has(rest[0])) {
    interval = 2;
    i = 1;
  }
  const unit = UNIT_WORDS[rest[i]];
  if (unit) {
    const tail = rest.slice(i + 1);
    if (tail.length === 0) return { unit, interval };
    // „every 2 weeks on mon, fri“, „every month on day 31“ (zápis exportu CSV).
    if (tail[0] !== 'on') return null;
    if (unit === 'month' && tail.length === 3 && tail[1] === 'day' && /^\d{1,2}$/.test(tail[2])) {
      return { unit, interval, monthDay: Number(tail[2]) };
    }
    if (unit !== 'week') return null;
    const days = weekdayList(tail.slice(1));
    return days ? { unit, interval, weekdays: days } : null;
  }
  if (i > 0 && interval !== 2) return null; // „každý 3 pátek“ nedává smysl
  const days = weekdayList(rest.slice(i));
  return days ? { unit: 'week', interval, weekdays: days } : null;
}

/** „pondeli a ctvrtek“, „mon, fri“ → [1, 4] / [1, 5], jinak `null`. */
function weekdayList(words) {
  const days = [];
  for (const word of words) {
    if (word === 'a' || word === 'and') continue;
    if (!(word in WEEKDAY_WORDS)) return null;
    days.push(WEEKDAY_WORDS[word] || 7);
  }
  return days.length ? days : null;
}

/** Slovo bez diakritiky a malými písmeny. */
const normalizeWord = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Pravidlo z textu (sloupec REPEAT / DATE v CSV, Todoist „every day“), nebo `null`.
 * @param {string} text
 */
export function parseRepeat(text) {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .map(normalizeWord)
    .filter(Boolean);
  return words.length ? repeatFromWords(words) : null;
}

/**
 * Kanonický anglický zápis pravidla (export CSV); `parseRepeat` ho přečte zpět beze ztráty.
 * @param {Repeat} repeat
 */
export function formatRepeat(repeat) {
  const every = repeat.from === 'done' ? 'every!' : 'every';
  const unit = repeat.interval === 1 ? repeat.unit : `${repeat.interval} ${repeat.unit}s`;
  let text = `${every} ${unit}`;
  if (repeat.unit === 'week' && repeat.weekdays) {
    text += ` on ${repeat.weekdays.map((d) => EN_DAYS[d - 1]).join(', ')}`;
  }
  if (repeat.unit === 'month' && repeat.monthDay) text += ` on day ${repeat.monthDay}`;
  return text;
}
