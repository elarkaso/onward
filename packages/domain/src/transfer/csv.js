/**
 * Minimální CSV podle RFC 4180: uvozovky, zdvojené uvozovky uvnitř, nové řádky
 * v buňce, CRLF i LF. Oddělovač se pozná z hlavičky (`,`, `;` z českého Excelu, tabulátor).
 */

const DELIMITERS = [',', ';', '\t'];

/** Spočítá oddělovače v prvním řádku mimo uvozovky a vybere nejčastější. */
export function detectDelimiter(text) {
  const counts = new Map(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && (char === '\n' || char === '\r')) break;
    else if (!quoted && counts.has(char)) counts.set(char, counts.get(char) + 1);
  }
  let best = ',';
  for (const [delimiter, count] of counts) if (count > counts.get(best)) best = delimiter;
  return best;
}

/**
 * @param {string} text obsah souboru (BOM se odstraní)
 * @returns {string[][]} řádky jako pole buněk; prázdné řádky se vynechají
 */
export function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(input);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) endCell();
    else if (char === '\n') endRow();
    else if (char === '\r') {
      if (input[i + 1] === '\n') i += 1;
      endRow();
    } else cell += char;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

/** Buňka v uvozovkách, jen když je to potřeba (oddělovač, uvozovky, nový řádek, mezery na kraji). */
function quote(value) {
  const text = value == null ? '' : String(value);
  return /[",;\t\r\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * TS11: Excel, LibreOffice i Google Sheets berou buňku začínající `=`, `+`, `-`, `@`, tabulátorem
 * nebo CR jako vzorec (CSV injection, OWASP). Úvodní `'` z ní udělá text. Apostrofy už na začátku
 * se počítají taky, aby převod šel jednoznačně vrátit: `'=x` → `''=x` → zpět `'=x`.
 */
const FORMULA_START = /^'*[=+\-@\t\r]/;

/** Text buňky pro export: hodnotu, kterou by tabulka vyhodnotila, předsadí `'`. */
export function escapeFormula(text) {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** Opak `escapeFormula` pro import: odebere jeden úvodní `'` před znakem vzorce. */
export function unescapeFormula(text) {
  return text.startsWith("'") && FORMULA_START.test(text) ? text.slice(1) : text;
}

/**
 * Řádky → CSV text. BOM na začátku říká Excelu, že soubor je v UTF-8 (jinak rozbije diakritiku).
 * @param {Array<Array<unknown>>} rows
 */
export function toCsv(rows) {
  return `\uFEFF${rows.map((row) => row.map(quote).join(',')).join('\r\n')}\r\n`;
}
