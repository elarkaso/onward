import { addDays } from './dates.js';
import { sortLabels, splitLabels } from './labels.js';
import { firstDue, repeatFromWords } from './repeat.js';

/**
 * Rychlé zadání (N10): z konce názvu úkolu vyčte termín a prioritu, např.
 * `Zavolat elektrikáři zítra !!` → název „Zavolat elektrikáři“, termín zítra, priorita střední.
 *
 * Rozpoznávají se POUZE koncové tokeny (opakovaně se odřízne rozpoznaný konec textu; nejvýš
 * jeden termín a jedna priorita, v libovolném pořadí). Slova uprostřed věty („po“, „ne“, „do“…)
 * se tak nikdy nesnědí. Český i anglický zápis se poznává bez ohledu na jazyk rozhraní.
 * Dny v týdnu jen celými slovy: zkratky jsou často běžná slova (česky „po“, „ne“, anglicky
 * „sun“, „sat“, „wed“ – „Lie in the sun“ nesmí dostat termín v neděli).
 *
 * F3: výjimkou jsou štítky `@štítek`: poznají se kdekoli v textu, protože `@` na začátku slova
 * běžná věta nemá (`splitLabels`). Termín a priorita se pak hledají na konci zbytku.
 */

/** @typedef {'none' | 'low' | 'medium' | 'high'} QuickPriority */

/** @type {Record<string, QuickPriority>} */
const PRIORITY_BY_BANGS = { '!': 'low', '!!': 'medium', '!!!': 'high' };

/** Slovo bez diakritiky a malými písmeny („Úterý“ → „utery“). */
const normalize = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const WEEKDAYS = {
  // 0 = neděle … 6 = sobota (jako `Date#getUTCDay`)
  pondeli: 1,
  utery: 2,
  streda: 3,
  stredu: 3,
  stredy: 3,
  ctvrtek: 4,
  ctvrtka: 4,
  patek: 5,
  patku: 5,
  sobota: 6,
  sobotu: 6,
  soboty: 6,
  nedele: 0,
  nedeli: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  sunday: 0,
};

const MONTHS = {
  ledna: 1,
  unora: 2,
  brezna: 3,
  dubna: 4,
  kvetna: 5,
  cervna: 6,
  cervence: 7,
  srpna: 8,
  zari: 9,
  rijna: 10,
  listopadu: 11,
  prosince: 12,
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const WEEKDAY_PREPOSITIONS = new Set(['v', 've', 'do', 'on', 'by']);
const DATE_PREPOSITIONS = new Set(['do', 'by', 'on']);
/** „do zítra“, „by tomorrow“ = termín zítra; „za 3 dny“ už předložku má. */
const RELATIVE_PREPOSITIONS = new Set(['do', 'by']);

const RELATIVE_DAYS = { dnes: 0, today: 0, zitra: 1, tomorrow: 1, pozitri: 2 };
const WEEK_PHRASES = new Set(['za tyden', 'in a week', 'next week']);
const MONTH_ALTERNATIVES = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

const RE_IN_DAYS = /^(?:za (\d{1,3}) (?:dni|dny|den|dnu)|in (\d{1,3}) days?)$/;
const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_CZ_NUMERIC = /^(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}))?$/;
const RE_DAY_MONTH = new RegExp(`^(\\d{1,2})\\.?\\s(${MONTH_ALTERNATIVES})(?:\\s(\\d{4}))?$`);
const RE_MONTH_DAY = new RegExp(`^(${MONTH_ALTERNATIVES})\\s(\\d{1,2})\\.?(?:\\s(\\d{4}))?$`);

/** Nejdelší sled slov, který tvoří jedno datum / jednu relativní frázi („5. prosince 2027“). */
const MAX_PHRASE_WORDS = 3;

const isRealDate = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

const iso = (y, m, d) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Datum bez roku: nejbližší výskyt dnes nebo později (únor 29. se hledá i v dalších letech). */
function nextOccurrence(month, day, today) {
  const year = Number(today.slice(0, 4));
  for (let y = year; y <= year + 8; y += 1) {
    if (!isRealDate(y, month, day)) continue;
    const candidate = iso(y, month, day);
    if (candidate >= today) return candidate;
  }
  return null;
}

function calendarDate(day, month, year, today) {
  if (year === undefined) return nextOccurrence(month, day, today);
  const y = Number(year);
  return isRealDate(y, month, day) ? iso(y, month, day) : null;
}

/** Den v týdnu: vždy NEJBLIŽŠÍ takový den striktně po dnešku (dnešní den v týdnu → za 7 dní). */
function nextWeekday(target, today) {
  const [y, m, d] = today.split('-').map(Number);
  const current = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(today, ((target - current + 6) % 7) + 1);
}

/** Termín podle normalizované fráze (slova oddělená jednou mezerou), nebo `null`. */
function dueFromPhrase(phrase, today) {
  if (phrase in RELATIVE_DAYS) return addDays(today, RELATIVE_DAYS[phrase]);
  if (WEEK_PHRASES.has(phrase)) return addDays(today, 7);
  if (phrase in WEEKDAYS) return nextWeekday(WEEKDAYS[phrase], today);

  const inDays = RE_IN_DAYS.exec(phrase);
  if (inDays) {
    const n = Number(inDays[1] ?? inDays[2]);
    return n >= 1 && n <= 365 ? addDays(today, n) : null;
  }

  const isoMatch = RE_ISO.exec(phrase);
  if (isoMatch) return calendarDate(Number(isoMatch[3]), Number(isoMatch[2]), isoMatch[1], today);

  const numeric = RE_CZ_NUMERIC.exec(phrase);
  if (numeric) return calendarDate(Number(numeric[1]), Number(numeric[2]), numeric[3], today);

  const dayMonth = RE_DAY_MONTH.exec(phrase);
  if (dayMonth) return calendarDate(Number(dayMonth[1]), MONTHS[dayMonth[2]], dayMonth[3], today);

  const monthDay = RE_MONTH_DAY.exec(phrase);
  if (monthDay) return calendarDate(Number(monthDay[2]), MONTHS[monthDay[1]], monthDay[3], today);

  return null;
}

/** Je fráze jen den v týdnu? (Předložky „v / ve“ se smí jen u nich.) */
const isWeekdayPhrase = (phrase) => phrase in WEEKDAYS;

/**
 * Termín na konci `words[0..end)`: nejdelší shoda i s volitelnou předložkou.
 * @returns {{ start: number, due: string } | null} `start` = index prvního slova tokenu
 */
function matchDue(words, end, today) {
  for (let size = Math.min(MAX_PHRASE_WORDS, end); size >= 1; size -= 1) {
    const phrase = words
      .slice(end - size, end)
      .map((w) => w.norm)
      .join(' ');
    const due = dueFromPhrase(phrase, today);
    if (!due) continue;
    let start = end - size;
    const before = start > 0 ? words[start - 1].norm : null;
    const prepositions = isWeekdayPhrase(phrase)
      ? WEEKDAY_PREPOSITIONS
      : phrase in RELATIVE_DAYS
        ? RELATIVE_PREPOSITIONS
        : WEEK_PHRASES.has(phrase) || RE_IN_DAYS.test(phrase)
          ? null
          : DATE_PREPOSITIONS;
    if (before && prepositions?.has(before)) start -= 1;
    return { start, due };
  }
  return null;
}

/** F2: nejdelší fráze opakování („každé pondělí a čtvrtek po dokončení“). */
const MAX_REPEAT_WORDS = 8;

/**
 * F2: opakování na konci `words[0..end)` (nejdelší shoda), nebo `null`.
 * @returns {{ start: number, repeat: import('./repeat.js').Repeat } | null}
 */
function matchRepeat(words, end) {
  for (let size = Math.min(MAX_REPEAT_WORDS, end); size >= 1; size -= 1) {
    const repeat = repeatFromWords(words.slice(end - size, end).map((w) => w.norm));
    if (repeat) return { start: end - size, repeat };
  }
  return null;
}

/**
 * @param {string} text surový název z pole
 * @param {string} today místní dnešek `YYYY-MM-DD`
 * @returns {{ title: string, due: string | null, priority: QuickPriority,
 *   repeat: import('./repeat.js').Repeat | null, labels: string[],
 *   tokens: { kind: 'label' | 'due' | 'priority' | 'repeat', text: string }[] }}
 *   `tokens`: nejdřív štítky, potom koncové části v pořadí, v jakém stály v textu. F2: opakování
 *   bez termínu dostane termín prvního výskytu (dnes nebo později). F3: `@štítek` kdekoli v textu
 *   (samostatné slovo); `labels` abecedně, bez duplicit.
 */
export function parseQuickAdd(text, today) {
  const none = { due: null, priority: /** @type {QuickPriority} */ ('none'), repeat: null };
  const split = splitLabels(text);
  // Název by zůstal prázdný → text se nechá beze změny (celé zadání je název).
  if (split.labels.length === 0 || !split.text) {
    const rest = parseEnd(text, today);
    return rest ? { ...rest, labels: [] } : { title: text, ...none, labels: [], tokens: [] };
  }
  const labels = sortLabels(split.labels);
  const labelTokens = split.tokens.map((token) => ({
    kind: /** @type {const} */ ('label'),
    text: token,
  }));
  const rest = parseEnd(split.text, today);
  if (!rest) return { title: split.text, ...none, labels, tokens: labelTokens };
  return { ...rest, labels, tokens: [...labelTokens, ...rest.tokens] };
}

/**
 * Termín, priorita a opakování z konce textu, nebo `null`, když na konci nic není (nebo by
 * název zůstal prázdný).
 * @param {string} text
 * @param {string} today
 */
function parseEnd(text, today) {
  const trimmed = text.trim();
  const words = [...trimmed.matchAll(/\S+/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    norm: normalize(m[0]),
    raw: m[0],
  }));

  let end = words.length;
  let due = null;
  let repeat = null;
  /** @type {QuickPriority} */
  let priority = 'none';
  /** @type {{ kind: 'due' | 'priority' | 'repeat', text: string }[]} */
  const tokens = [];
  const cut = (kind, start) => {
    tokens.unshift({ kind, text: trimmed.slice(words[start].start, words[end - 1].end) });
    end = start;
  };

  while (end > 0) {
    const bangs = PRIORITY_BY_BANGS[words[end - 1].raw];
    if (bangs && priority === 'none') {
      priority = bangs;
      cut('priority', end - 1);
      continue;
    }
    // Opakování dřív než termín: „každý pátek“ nesmí skončit jako termín „pátek“.
    const every = repeat === null ? matchRepeat(words, end) : null;
    if (every) {
      repeat = every.repeat;
      cut('repeat', every.start);
      continue;
    }
    const match = due === null ? matchDue(words, end, today) : null;
    if (!match) break;
    due = match.due;
    cut('due', match.start);
  }

  if (end === 0 || tokens.length === 0) return null;
  if (repeat && due === null) due = firstDue(repeat, today);
  return { title: trimmed.slice(0, words[end - 1].end), due, priority, repeat, tokens };
}
