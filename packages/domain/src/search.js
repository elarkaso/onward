/**
 * Vyhledávání bez ohledu na velikost písmen a diakritiku („dlaz“ najde „Dlažbu“).
 *
 * Proč ne textový index MongoDB: nezná češtinu (stemming jen pro ~15 jiných jazyků)
 * a hledá jen celá slova, takže „dlaž“ by „dlažbu“ nenašlo. Pro osobní měřítko
 * (stovky až tisíce úkolů) stačí regulární výraz nad indexem `ownerId`.
 *
 * Výraz se skládá ze tříd znaků: `z` → `[zźżž]`. Stejný výraz použije server pro
 * dotaz i frontend pro zvýraznění shody, takže se nikdy nerozejdou.
 */

/** Základní písmeno → všechny varianty s diakritikou (čeština, slovenština, okolní jazyky). */
const VARIANTS = {
  a: 'aáäàâăąå',
  c: 'cčćç',
  d: 'dď',
  e: 'eéěëèêę',
  i: 'iíïìî',
  l: 'lĺľł',
  n: 'nňńñ',
  o: 'oóöôòőø',
  r: 'rřŕ',
  s: 'sšśş',
  t: 'tťţ',
  u: 'uúůüùûű',
  y: 'yýÿ',
  z: 'zžźż',
};

/** Písmeno s diakritikou → základní písmeno. */
const BASE = new Map();
for (const [base, chars] of Object.entries(VARIANTS)) {
  for (const char of chars) BASE.set(char, base);
}

export const SEARCH_LIMITS = { queryLength: 100, terms: 5, results: 50 };

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Dotaz → slova k hledání (malá písmena, bez prázdných, nejvýš 5).
 * @param {string} query
 * @returns {string[]}
 */
export function searchTerms(query) {
  return (
    String(query ?? '')
      .slice(0, SEARCH_LIMITS.queryLength)
      // Řídicí znaky v hledání nedávají smysl a NUL by MongoDB v regexu odmítla.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .toLocaleLowerCase('cs')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, SEARCH_LIMITS.terms)
  );
}

/**
 * Slovo → zdroj regulárního výrazu nezávislého na diakritice (použít s příznakem `i`).
 * @param {string} term
 */
export function termPattern(term) {
  let source = '';
  for (const char of term.toLocaleLowerCase('cs')) {
    const base = BASE.get(char) ?? char;
    // Velká písmena výslovně: příznak `i` v MongoDB (PCRE) nemusí sjednotit velikost u znaků mimo ASCII.
    const chars = VARIANTS[base];
    source += chars ? `[${chars}${chars.toLocaleUpperCase('cs')}]` : escapeRegex(char);
  }
  return source;
}

/**
 * Úryvek dlouhého textu (poznámky) kolem první shody: „…zbytek dlažby nechat…“.
 * @param {string} text
 * @param {string[]} terms
 * @param {number} [radius] znaků na každou stranu
 * @returns {string | null} null, když text žádné slovo neobsahuje
 */
export function snippet(text, terms, radius = 60) {
  let first = -1;
  for (const term of terms) {
    const match = new RegExp(termPattern(term), 'i').exec(text);
    if (match && (first === -1 || match.index < first)) first = match.index;
  }
  if (first === -1) return null;
  const start = Math.max(0, first - radius);
  const end = Math.min(text.length, first + radius);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

/**
 * Rozdělí text na části se shodou a bez ní (pro `<mark>` na frontendu).
 * @param {string} text
 * @param {string[]} terms
 * @returns {Array<{ text: string, match: boolean }>}
 */
export function highlight(text, terms) {
  if (!terms.length) return [{ text, match: false }];
  const regex = new RegExp(terms.map(termPattern).join('|'), 'gi');
  const parts = [];
  let last = 0;
  for (const match of text.matchAll(regex)) {
    if (match[0] === '') continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index), match: false });
    parts.push({ text: match[0], match: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
}
