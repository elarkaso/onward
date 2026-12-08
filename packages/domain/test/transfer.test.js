import { describe, expect, it } from 'vitest';
import {
  IMPORT_LIMITS,
  applyChanges,
  buildExport,
  createState,
  materializePlan,
  parseCsv,
  parseDue,
  parsePriority,
  planFromCsv,
  planFromJson,
  projectToCsv,
  sectionsOf,
  siblingsOf,
  summarizePlan,
  toCsv,
} from '../src/index.js';
import { NOW, World, id } from './fixtures.js';

const reason = (fn) => {
  try {
    fn();
  } catch (error) {
    expect(error.code).toBe('IMPORT_INVALID');
    return error.issues[0].reason;
  }
  throw new Error('expected IMPORT_INVALID');
};

let counter = 0;
const newId = () => `00000000-0000-4000-8000-${String((counter += 1)).padStart(12, '0')}`;

/** Plán → stav (stejně jako server) pro kontrolu výsledné struktury. */
const materialize = (plan, existingProjects = []) => {
  const result = materializePlan(plan, { existingProjects, newId, now: NOW });
  return { ...result, state: applyChanges(createState(), result.changes) };
};

/** Strom projektu jako text: „Oddíl/Úkol/Pod-úkol“ v pořadí. */
const outline = (state, projectId) => {
  const lines = [];
  const walk = (task, path) => {
    lines.push(`${path}/${task.title}${task.done ? ' ✓' : ''}`);
    for (const child of siblingsOf(state, task.sectionId, task._id))
      walk(child, `${path}/${task.title}`);
  };
  for (const section of sectionsOf(state, projectId)) {
    lines.push(section.name);
    for (const task of siblingsOf(state, section._id, null)) walk(task, section.name);
  }
  return lines;
};

describe('parseCsv / toCsv', () => {
  it('handles quotes, escaped quotes, newlines in cells, CRLF and BOM', () => {
    const text = '\uFEFFa,b\r\n"x, y","řekl ""ahoj"""\r\n"více\nřádků",z\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b'],
      ['x, y', 'řekl "ahoj"'],
      ['více\nřádků', 'z'],
    ]);
  });

  it('detects semicolon (Czech Excel) and tab delimiters and skips empty lines', () => {
    expect(parseCsv('a;b\n1;2,5\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2,5'],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('round-trips any cell content', () => {
    const rows = [
      ['TYPE', 'CONTENT'],
      ['task', ' mezera, "uvozovky";\nnový řádek '],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe('CSV value parsing', () => {
  it.each([
    ['1', 'high'],
    ['4', 'none'],
    ['', 'none'],
    ['Vysoká', 'high'],
    ['!!', 'medium'],
    ['p3', 'low'],
    ['urgentní?', null],
  ])('priority %j → %j', (value, expected) => expect(parsePriority(value)).toBe(expected));

  it.each([
    ['2026-12-05', '2026-12-05'],
    ['2026-12-05T10:30:00Z', '2026-12-05'],
    ['5. 12. 2026', '2026-12-05'],
    ['5.12.2026', '2026-12-05'],
    ['30. 2. 2026', null],
    ['every day', null],
  ])('due %j → %j', (value, expected) => expect(parseDue(value)).toBe(expected));
});

describe('planFromCsv (import from other apps)', () => {
  it('reads a Todoist CSV: sections, indent, priority 1 = high, notes, recurring and unsupported dates', () => {
    const csv = [
      'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE',
      'task,Bez oddílu,,4,1,,,,,',
      'section,Tento týden,,,,,,,,',
      'task,Koupit letenky,Praha → Tokio,1,1,Evan (1),,2026-12-05,en,',
      'task,Vybrat sedadlo,,4,2,,,,,',
      'note,Okénko,,,,,,,,',
      'task,Zaplatit,,3,1,,,every day,en,',
      'task,Zítra,,4,1,,,tomorrow,en,',
    ].join('\n');
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Japonsko', today: '2026-12-04' });
    const { state, projectIds } = materialize(plan);
    expect(outline(state, projectIds[0])).toEqual([
      'Úkoly',
      'Úkoly/Bez oddílu',
      'Tento týden',
      'Tento týden/Koupit letenky',
      'Tento týden/Koupit letenky/Vybrat sedadlo',
      'Tento týden/Zaplatit',
      'Tento týden/Zítra',
    ]);
    const tasks = [...state.tasks.values()];
    const letenky = tasks.find((t) => t.title === 'Koupit letenky');
    expect(letenky).toMatchObject({ priority: 'high', due: '2026-12-05', note: 'Praha → Tokio' });
    expect(tasks.find((t) => t.title === 'Vybrat sedadlo').note).toBe('Okénko');
    // F2: opakování z DATE dostane termín prvního výskytu (dnes).
    expect(tasks.find((t) => t.title === 'Zaplatit')).toMatchObject({
      due: '2026-12-04',
      repeat: { unit: 'day', interval: 1, from: 'due' },
    });
    expect(warnings).toEqual([{ code: 'DATE_IGNORED', line: 8, value: 'tomorrow' }]);
    expect(state.projects.get(projectIds[0]).name).toBe('Japonsko');
  });

  it('reads a generic spreadsheet with Czech headers, a section column and semicolons', () => {
    const csv =
      'Název;Oddíl;Termín;Hotovo;Úroveň\nA;Backlog;24. 12. 2026;ano;\nB;Hotovo;;ne;\nB1;Hotovo;;x;3';
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Tabulka' });
    const { state, projectIds } = materialize(plan);
    expect(outline(state, projectIds[0])).toEqual([
      'Backlog',
      'Backlog/A ✓',
      'Hotovo',
      'Hotovo/B',
      'Hotovo/B/B1 ✓',
    ]);
    expect(warnings).toEqual([{ code: 'INDENT_FIXED', line: 4, value: '3' }]);
  });

  it('rejects files without a title column or without rows', () => {
    expect(reason(() => planFromCsv('foo,bar\n1,2', { projectName: 'x' }))).toBe('NO_TITLE_COLUMN');
    expect(reason(() => planFromCsv('CONTENT\n', { projectName: 'x' }))).toBe('EMPTY');
  });

  it('skips rows without a title and unknown types with a warning per line', () => {
    const { plan, warnings } = planFromCsv('TYPE,CONTENT\ntask,\nlabel,x\ntask,Ok', {
      projectName: 'x',
    });
    expect(summarizePlan(plan).tasks).toBe(1);
    expect(warnings.map((w) => `${w.line}:${w.code}`)).toEqual([
      '2:TITLE_EMPTY_SKIPPED',
      '3:UNKNOWN_TYPE',
    ]);
  });
});

describe('Onward CSV export → import keeps the project', () => {
  it('round-trips sections, nesting, order, priority, due date, note, done and collapsed', () => {
    const w = new World().project('Byt', { sections: ['Později'] });
    w.task('Dlažba', 'Byt/Úkoly', null, {
      priority: 'high',
      due: '2026-12-24',
      note: 'řádek 1\nřádek 2',
    });
    w.task('Změřit', 'Byt/Úkoly', 'Dlažba').task('Vybrat', 'Byt/Úkoly', 'Dlažba');
    w.task('Kuchyň', 'Později');
    w.run('task.complete', { id: id('Změřit') });
    w.run('section.collapse', { id: id('Později'), collapsed: true });

    const csv = projectToCsv(w.state, id('Byt'));
    const { plan, warnings } = planFromCsv(csv, { projectName: 'Byt (kopie)' });
    const { state, projectIds } = materialize(plan);

    expect(warnings).toEqual([]);
    expect(outline(state, projectIds[0])).toEqual(outline(w.state, id('Byt')));
    const copy = [...state.tasks.values()].find((t) => t.title === 'Dlažba');
    expect(copy).toMatchObject({ priority: 'high', due: '2026-12-24', note: 'řádek 1\nřádek 2' });
    expect(sectionsOf(state, projectIds[0])[1].collapsed).toBe(true);
  });

  it('TS11: cells a spreadsheet would run as a formula are exported as text and come back unchanged', () => {
    const titles = [
      '=HYPERLINK("https://evil.example","Klikni")',
      '+420 777 123 456',
      '-5 °C v noci',
      '@kolega',
      "'=už s apostrofem",
      "''+dva apostrofy",
      "'jen apostrof",
      'Obyčejný úkol',
    ];
    const w = new World().project('Byt', { sections: ['=SUM(A1:A9)'] });
    for (const title of titles) w.task(title, 'Byt/Úkoly');
    w.task('S poznámkou', '=SUM(A1:A9)', null, { note: '- odrážka\n- druhá' });

    const csv = projectToCsv(w.state, id('Byt'));
    const cells = parseCsv(csv).flatMap((row) => row.slice(1, 3));
    // Žádná buňka nezačíná znakem vzorce (CR a tabulátor se v textu z buňky zbaví ořezáním).
    expect(cells.filter((cell) => /^[=+\-@\t\r]/.test(cell))).toEqual([]);
    expect(cells).toContain('\'=HYPERLINK("https://evil.example","Klikni")');
    expect(cells).toContain("'- odrážka\n- druhá");
    expect(cells).toContain("'jen apostrof");

    const { plan, warnings } = planFromCsv(csv, { projectName: 'Byt (kopie)' });
    const { state, projectIds } = materialize(plan);
    expect(warnings).toEqual([]);
    expect(outline(state, projectIds[0])).toEqual(outline(w.state, id('Byt')));
    const copy = [...state.tasks.values()].find((t) => t.title === 'S poznámkou');
    expect(copy.note).toBe('- odrážka\n- druhá');
  });

  it('TS11: a leading apostrophe before a formula character is removed from any imported CSV', () => {
    const { plan } = planFromCsv("Název;Poznámka\n'=1+1;'@x\n'text;'", { projectName: 'x' });
    const tasks = plan.projects[0].sections[0].tasks;
    expect(tasks.map((t) => [t.title, t.note])).toEqual([
      ['=1+1', '@x'],
      ["'text", "'"],
    ]);
  });
});

describe('JSON backup', () => {
  const world = () => {
    const w = new World().project('A', { sections: ['Backlog'] }).project('B');
    w.task('T1', 'A/Úkoly')
      .task('T1a', 'A/Úkoly', 'T1')
      .task('T2', 'Backlog')
      .task('T3', 'B/Úkoly');
    w.run('task.complete', { id: id('T1a') });
    w.run('project.archive', { id: id('B') });
    return w;
  };
  const exportOf = (w) =>
    JSON.parse(
      JSON.stringify(
        buildExport(
          {
            projects: [...w.state.projects.values()],
            sections: [...w.state.sections.values()],
            tasks: [...w.state.tasks.values()],
          },
          NOW,
        ),
      ),
    );

  it('restores every project with the same structure, status and timestamps but new ids', () => {
    const w = world();
    const { plan } = planFromJson(exportOf(w));
    const { state, projectIds } = materialize(plan);
    expect(projectIds).toHaveLength(2);
    expect(outline(state, projectIds[0])).toEqual(outline(w.state, id('A')));
    expect(state.projects.get(projectIds[1]).status).toBe('archived');
    expect(state.tasks.has(id('T1'))).toBe(false);
    const done = [...state.tasks.values()].find((t) => t.title === 'T1a');
    expect(done.doneAt).toBe(w.get('T1a').doneAt);
  });

  it('rejects foreign JSON, broken references and cycles', () => {
    const w = world();
    expect(reason(() => planFromJson({ tasks: [] }))).toBe('NOT_ONWARD_EXPORT');

    const orphan = exportOf(w);
    orphan.tasks[0].sectionId = 'neexistuje';
    expect(reason(() => planFromJson(orphan))).toBe('BROKEN_REFERENCE');

    const cycle = exportOf(w);
    const [a, b] = cycle.tasks.filter((t) => t.sectionId === id('A/Úkoly'));
    a.parentId = b._id;
    b.parentId = a._id;
    expect(reason(() => planFromJson(cycle))).toBe('BROKEN_REFERENCE');
  });
});

describe('materializePlan', () => {
  const plan = (sections, status = 'active') => ({ projects: [{ name: 'P', status, sections }] });
  const task = (title, done = false, children = []) => ({
    title,
    done,
    priority: 'none',
    due: null,
    note: '',
    children,
  });

  it('adds the section „Úkoly“ to a project without sections (I1)', () => {
    const { state, projectIds } = materialize(plan([]));
    expect(sectionsOf(state, projectIds[0]).map((s) => s.name)).toEqual(['Úkoly']);
  });

  it('completes open children of a done task (I4) and reports it', () => {
    const { state, warnings } = materialize(
      plan([{ name: 'S', collapsed: false, tasks: [task('Rodič', true, [task('Dítě')])] }]),
    );
    expect([...state.tasks.values()].every((t) => t.done)).toBe(true);
    expect(warnings).toEqual([{ code: 'DONE_CASCADED', value: 'Dítě' }]);
  });

  it('places imported projects after all existing ones', () => {
    const { state, projectIds } = materialize(plan([]), [{ _id: 'x', rank: 'a5' }]);
    expect(state.projects.get(projectIds[0]).rank > 'a5').toBe(true);
  });

  it('refuses imports above the limits', () => {
    const tasks = Array.from({ length: 5001 }, (_, i) => task(`T${i}`));
    expect(reason(() => materialize(plan([{ name: 'S', collapsed: false, tasks }])))).toBe(
      'TOO_LARGE',
    );
  });
});

describe('import limits before parsing (N11: one user must not block the server)', () => {
  it('CSV with too many rows fails fast, deep indentation is linear', () => {
    const huge = `CONTENT\n${'x\n'.repeat(IMPORT_LIMITS.rows + 1)}`;
    expect(reason(() => planFromCsv(huge, { projectName: 'P' }))).toBe('TOO_LARGE');

    // každý řádek o úroveň hlouběji: dřív O(n²) kopírování zásobníku
    const rows = Array.from({ length: 5000 }, (_, i) => `t${i},${i + 1}`).join('\n');
    const started = performance.now();
    const { plan: deep } = planFromCsv(`CONTENT,INDENT\n${rows}`, { projectName: 'P' });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(deep.projects[0].sections[0].tasks).toHaveLength(1);
  });

  it('JSON over the limits fails before validating any row', () => {
    const data = {
      format: 'onward-export',
      version: 1,
      projects: [null],
      sections: Array.from({ length: IMPORT_LIMITS.sections + 1 }, () => null),
      tasks: [],
    };
    expect(reason(() => planFromJson(data))).toBe('TOO_LARGE');
    expect(reason(() => planFromJson({ ...data, sections: [] }))).toBe('INVALID_JSON');
  });
});
