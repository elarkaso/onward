import { DEFAULT_NAMES } from '../commands/projects.js';
import { localDateString } from '../dates.js';
import { cleanLabels, splitLabels } from '../labels.js';
import { firstDue, formatRepeat, normalizeRepeat, parseRepeat } from '../repeat.js';
import { LIMITS } from '../schemas.js';
import { childrenOf, sectionsOf, topLevelOf } from '../tree.js';
import { escapeFormula, parseCsv, toCsv, unescapeFormula } from './csv.js';
import { IMPORT_LIMITS, cleanLine, cleanNote, importError } from './plan.js';

/**
 * CSV jednoho projektu ve formátu, který používá Todoist (TYPE, CONTENT, DESCRIPTION,
 * PRIORITY, INDENT, DATE) a rozumí mu řada dalších aplikací. Onward přidává sloupce
 * IS_COLLAPSED (také Todoist) a DONE, aby export → import nic neztratil.
 * F3: štítky jsou jako v Todoistu na konci CONTENT („Koupit mléko @nákup“); import je odtud
 * vyjme, případně je čte i ze sloupce LABELS (štítky oddělené čárkou nebo mezerou).
 * https://www.todoist.com/help/articles/import-or-export-todoist-project-templates-YC8YvN
 */
export const CSV_HEADER = [
  'TYPE',
  'CONTENT',
  'DESCRIPTION',
  'PRIORITY',
  'INDENT',
  'DATE',
  'IS_COLLAPSED',
  'DONE',
  // F2: pravidlo opakování (`formatRepeat`, např. „every week on mon, fri“); DATE nese další termín.
  'REPEAT',
];

/** Priorita Onwardu ↔ Todoist (1 = nejvyšší, 4 = žádná). */
const TO_TODOIST = { high: 1, medium: 2, low: 3, none: 4 };

/**
 * Projekt → CSV text (oddíly v pořadí, pod každým úkoly do hloubky včetně hotových).
 * @param {import('../state.js').ProjectState} state
 * @param {string} projectId
 */
export function projectToCsv(state, projectId) {
  const rows = [CSV_HEADER];
  const walk = (task, depth) => {
    rows.push([
      'task',
      escapeFormula([task.title, ...(task.labels ?? []).map((label) => `@${label}`)].join(' ')),
      escapeFormula(task.note),
      TO_TODOIST[task.priority],
      depth,
      task.due ?? '',
      '',
      task.done ? 'TRUE' : 'FALSE',
      task.repeat ? formatRepeat(task.repeat) : '',
    ]);
    for (const child of childrenOf(state, task._id)) walk(child, depth + 1);
  };
  for (const section of sectionsOf(state, projectId)) {
    rows.push([
      'section',
      escapeFormula(section.name),
      '',
      '',
      '',
      '',
      section.collapsed ? 'TRUE' : 'FALSE',
      '',
      '',
    ]);
    for (const task of topLevelOf(state, section._id)) walk(task, 1);
  }
  return toCsv(rows);
}

// ---------- import ----------

/** Hlavička bez diakritiky, malými písmeny, bez mezer a podtržítek. */
const normalize = (text) =>
  String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

/** Sloupce, kterým rozumíme, a jejich běžné názvy v jiných aplikacích (cs i en). */
const COLUMN_ALIASES = {
  type: ['type', 'typ', 'kind'],
  title: ['content', 'title', 'name', 'task', 'taskname', 'nazev', 'ukol', 'text', 'subject'],
  note: ['description', 'note', 'notes', 'poznamka', 'popis', 'comment'],
  priority: ['priority', 'priorita'],
  indent: ['indent', 'level', 'uroven', 'hloubka', 'depth'],
  due: ['date', 'due', 'duedate', 'termin', 'datum', 'deadline'],
  done: ['done', 'completed', 'complete', 'iscompleted', 'hotovo', 'status', 'stav'],
  section: ['section', 'oddil', 'list', 'column', 'group', 'sekce'],
  collapsed: ['iscollapsed', 'collapsed', 'sbaleno'],
  repeat: ['repeat', 'recurrence', 'recurring', 'opakovani', 'opakuje'],
  labels: ['labels', 'label', 'tags', 'tag', 'stitky', 'stitek'],
};

function mapColumns(header) {
  const normalized = header.map(normalize);
  const columns = {};
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    const index = normalized.findIndex((name) => aliases.includes(name));
    if (index !== -1) columns[key] = index;
  }
  return columns;
}

const PRIORITY_WORDS = {
  high: ['high', 'vysoka', '!!!', 'p1', '1', 'urgent'],
  medium: ['medium', 'stredni', '!!', 'p2', '2'],
  low: ['low', 'nizka', '!', 'p3', '3'],
  none: ['none', 'zadna', 'p4', '4', ''],
};

/** @returns {string | null} priorita, nebo null, když hodnotě nerozumíme */
export function parsePriority(value) {
  const text = normalize(value);
  for (const [priority, words] of Object.entries(PRIORITY_WORDS)) {
    if (words.includes(text)) return priority;
  }
  return null;
}

const TRUE_WORDS = ['true', '1', 'yes', 'ano', 'x', 'done', 'hotovo', 'completed', 'ok', '✓'];

/** Skutečné kalendářní datum? (30. 2. neprojde) */
function isRealDate(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * Datum z CSV: `2026-12-05`, `2026-12-05T10:00…` nebo český zápis `5. 12. 2026` / `5.12.2026`.
 * Slovní termíny („tomorrow“) neumíme → null. Opakování („every day“) čte `planFromCsv` (F2).
 * @returns {string | null} `YYYY-MM-DD`
 */
export function parseDue(value) {
  const text = String(value ?? '').trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(text);
  if (match) {
    const [, y, m, d] = match.map(Number);
    return isRealDate(y, m, d) ? text.slice(0, 10) : null;
  }
  match = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(text);
  if (match) {
    const [, d, m, y] = match.map(Number);
    if (!isRealDate(y, m, d)) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

/**
 * CSV (Todoist nebo podobný seznam) → ImportPlan s jedním projektem.
 *
 * Oddíly lze zadat dvěma způsoby: řádky `TYPE=section` (Todoist), nebo sloupcem
 * s názvem oddílu u každého úkolu. Úkoly bez oddílu jdou do „Úkoly“. Zanoření určuje
 * INDENT (1 = nejvyšší úroveň). Řádek `TYPE=note` se připojí k poznámce předchozího úkolu.
 *
 * @param {string} text
 * F2: opakování ze sloupce REPEAT, nebo (Todoist) z DATE, když v něm je pravidlo místo data
 * („every monday“). Pravidlo bez data dostane termín prvního výskytu od `today`.
 *
 * @param {{ projectName: string, names?: typeof DEFAULT_NAMES.cs, today?: string }} options
 *   `names` = výchozí názvy v jazyce uživatele (oddíl pro úkoly bez oddílu),
 *   `today` = místní dnešek uživatele (výchozí: dnešek serveru)
 * @returns {{ plan: import('./plan.js').ImportPlan, warnings: import('./plan.js').ImportWarning[] }}
 */
export function planFromCsv(
  text,
  { projectName, names = DEFAULT_NAMES.cs, today = localDateString() },
) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw importError('EMPTY');
  const columns = mapColumns(rows[0]);
  if (columns.title === undefined) throw importError('NO_TITLE_COLUMN');

  const warnings = [];
  const sections = [];
  const sectionByName = new Map();
  let current = null; // aktuální oddíl
  let stack = []; // předci posledního úkolu v aktuálním oddílu (index = hloubka − 1)
  let lastTask = null;

  const openSection = (name, collapsed = false) => {
    const key = name.toLocaleLowerCase('cs');
    let section = sectionByName.get(key);
    if (!section) {
      section = { name, collapsed, tasks: [] };
      sections.push(section);
      sectionByName.set(key, section);
    }
    if (section !== current) {
      current = section;
      stack = [];
    }
    return section;
  };

  // Velikost hlídat před rozborem: obří soubor nesmí zablokovat server ostatním (N11).
  if (rows.length - 1 > IMPORT_LIMITS.rows) {
    throw importError('TOO_LARGE', `${rows.length - 1} rows`);
  }

  rows.slice(1).forEach((row, index) => {
    const line = index + 2; // řádek 1 je hlavička
    const cell = (key) => (columns[key] === undefined ? '' : (row[columns[key]] ?? '').trim());
    // TS11: text, který export chránil před vyhodnocením jako vzorec (`'=…`), se vrátí do původní podoby.
    const text = (key) => unescapeFormula(cell(key));
    const warn = (code, value) => warnings.push({ code, line, value });
    const type = normalize(cell('type') || 'task');

    if (type === 'section' || type === 'oddil') {
      const name = cleanLine(text('title'), LIMITS.name, (c) => warn(c));
      if (name) openSection(name, TRUE_WORDS.includes(normalize(cell('collapsed'))));
      else warn('TITLE_EMPTY_SKIPPED');
      return;
    }
    if (type === 'note' || type === 'comment' || type === 'poznamka') {
      if (!lastTask) return warn('NOTE_WITHOUT_TASK');
      const addition = text('title');
      lastTask.note = cleanNote(lastTask.note ? `${lastTask.note}\n${addition}` : addition, (c) =>
        warn(c),
      );
      return;
    }
    if (type !== 'task' && type !== 'ukol' && type !== 'item') {
      return warn('UNKNOWN_TYPE', cell('type'));
    }

    // F3: Todoist nese štítky v názvu („Koupit mléko @nákup“). Vyjmou se před zkrácením názvu
    // (export je připojí za název s 500 znaky); název ze samých štítků zůstane celý.
    const content = text('title');
    const named = splitLabels(content.replace(/[\r\n\t]+/g, ' '));
    const title = cleanLine(named.text || content, LIMITS.title, (c) => warn(c));
    if (!title) return warn('TITLE_EMPTY_SKIPPED');
    const labels = cleanLabels(
      [
        ...(named.text ? named.labels : []),
        ...cell('labels')
          .split(/[\s,;]+/)
          .filter(Boolean),
      ],
      (c) => warn(c),
    );

    const sectionName = cleanLine(text('section'), LIMITS.name, (c) => warn(c));
    if (sectionName) openSection(sectionName);
    else if (!current) openSection(names.section);

    let priority = parsePriority(cell('priority'));
    if (priority === null) {
      warn('PRIORITY_IGNORED', cell('priority'));
      priority = 'none';
    }
    const rawDue = cell('due');
    let due = rawDue ? parseDue(rawDue) : null;
    const rawRepeat = cell('repeat');
    let repeat = rawRepeat ? parseRepeat(rawRepeat) : null;
    if (rawRepeat && !repeat) warn('REPEAT_IGNORED', rawRepeat);
    if (rawDue && !due) {
      // Todoist: opakovaný úkol má v DATE pravidlo („every day“) místo data.
      const fromDate = parseRepeat(rawDue);
      if (fromDate) repeat ??= fromDate;
      else warn('DATE_IGNORED', rawDue);
    }
    if (repeat) {
      due ??= firstDue(repeat, today);
      repeat = normalizeRepeat(repeat, due);
    }

    let depth = Number.parseInt(cell('indent') || '1', 10);
    if (!Number.isFinite(depth) || depth < 1) depth = 1;
    if (depth > stack.length + 1) {
      warn('INDENT_FIXED', cell('indent'));
      depth = stack.length + 1;
    }

    const task = {
      title,
      done: TRUE_WORDS.includes(normalize(cell('done'))),
      priority,
      due,
      note: cleanNote(text('note'), (c) => warn(c)),
      repeat,
      labels,
      children: [],
    };
    (depth === 1 ? current.tasks : stack[depth - 2].children).push(task);
    // Bez kopírování: hluboké zanoření by jinak stálo O(n²).
    stack.length = depth - 1;
    stack.push(task);
    lastTask = task;
  });

  if (sections.length === 0) throw importError('EMPTY');
  const name = cleanLine(projectName, LIMITS.name, () => {}) ?? names.importedProject;
  return { plan: { projects: [{ name, status: 'active', sections }] }, warnings };
}
