import { LOCALES, translate } from '../../i18n/index.js';
import { THEME_OPTIONS } from '../theme/theme.js';

/**
 * N17: čistý model palety příkazů. Z projektů s oddíly (cache), výsledků serveru a dotazu
 * složí položky; nic z toho nesahá na React ani na síť. Položka nese popis `action`, který
 * provede až `CommandPalette` po zavření dialogu.
 *
 * @typedef {{ type: 'mode', mode: 'newTask' | 'theme' | 'language' }
 *   | { type: 'navigate', to: string }
 *   | { type: 'section', projectId: string, sectionId: string }
 *   | { type: 'newTask', projectId: string, sectionId: string }
 *   | { type: 'newProject' }
 *   | { type: 'duplicateTask', projectId: string, taskId: string }
 *   | { type: 'theme', id: string }
 *   | { type: 'language', id: string }} PaletteAction
 * @typedef {{ id: string, group: string, groupLabel: string, label: string, hint?: string,
 *   hintPrefix?: string, icon: string, action: PaletteAction, alt?: PaletteAction | null }} PaletteItem
 */

/** Nejvýš tolik úkolů ze serveru se ukáže přímo v paletě; zbytek je na stránce hledání. */
export const TASK_LIMIT = 8;
/** Nejvýš tolik oddílů při psaní (osobní měřítko, ale DOM zůstane malý). */
const SECTION_LIMIT = 30;
/** F3: nejvýš tolik štítků v paletě (účet jich může mít tisíc); zbytek najde psaní. */
const LABEL_LIMIT = 30;

/** Bez diakritiky a velkých písmen: „dlaz“ najde „Dlažbu“ (stejně jako `MoveDialog` a hledání). */
export const fold = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/** Dotaz → slova (nejvýš 5), každé musí v položce být. */
export const queryTerms = (query) => fold(query).split(/\s+/).filter(Boolean).slice(0, 5);

/**
 * Shoda všech slov dotazu v textech položky; menší skóre = lepší (slovo na začátku slova).
 * @param {string[]} terms
 * @param {Array<string | undefined>} texts
 * @returns {number | null} `null` = neodpovídá
 */
export function matchScore(terms, texts) {
  if (!terms.length) return 0;
  const haystack = fold(texts.filter(Boolean).join(' '));
  const words = haystack.split(/[^\p{L}\p{N}]+/u);
  let score = 0;
  for (const term of terms) {
    if (!haystack.includes(term)) return null;
    if (!words.some((word) => word.startsWith(term))) score += 1;
  }
  return score;
}

/** Odpovídající položky seřazené podle skóre (stabilně, jinak zůstane pořadí zdroje). */
function ranked(terms, entries, textsOf) {
  return entries
    .map((entry) => ({ entry, score: matchScore(terms, textsOf(entry)) }))
    .filter(({ score }) => score !== null)
    .sort((a, b) => a.score - b.score)
    .map(({ entry }) => entry);
}

/** Oddíly, do kterých jde přidat úkol: aktivní a ne ten pro dokončené (ten nemá řádek přidání). */
export function eligibleSections(project) {
  return (project.sections ?? []).filter(
    (section) => section._id !== project.doneSectionId && !section.archivedAt,
  );
}

/**
 * Cíl příkazu „Nový úkol“ v právě otevřeném projektu: jeho první vhodný oddíl.
 * Mimo projekt (nebo v archivovaném, který mezi aktivními není) je `null` a paleta nechá vybrat.
 */
export function currentProjectTarget(projects, projectId) {
  const project = projects.find((p) => p._id === projectId);
  const section = project && eligibleSections(project)[0];
  return section ? { project, section } : null;
}

/** Cesta úkolu: „Projekt › Oddíl › rodič“. */
export const taskPath = (task) =>
  [task.context.projectName, task.context.sectionName, ...task.context.parents].join(' › ');

const LANGUAGE_OPTIONS = ['system', ...LOCALES];

/** Položka bez pomocných klíčových slov. */
function plain({ keywords: _keywords, ...item }) {
  return item;
}

/** Texty ve všech jazycích, aby „trash“ našlo Koš i v české aplikaci. */
const everyLocale = (key, params) => LOCALES.map((locale) => translate(locale, key, params));

function mainActions(projects, currentProjectId, typing, t, task) {
  const target = currentProjectTarget(projects, currentProjectId);

  /** @type {Array<Omit<PaletteItem, 'group' | 'groupLabel'> & { keywords: string[], direct?: boolean }>} */
  const actions = [
    target
      ? {
          id: 'new-task',
          icon: 'plus',
          label: t('palette.action.newTask'),
          hint: `${target.project.name} › ${target.section.name}`,
          keywords: everyLocale('palette.action.newTask'),
          action: {
            type: 'newTask',
            projectId: target.project._id,
            sectionId: target.section._id,
          },
        }
      : {
          id: 'new-task',
          icon: 'plus',
          label: t('palette.action.newTask'),
          hint: t('palette.action.newTaskChoose'),
          keywords: everyLocale('palette.action.newTask'),
          action: { type: 'mode', mode: 'newTask' },
        },
    ...(target
      ? [
          {
            id: 'new-task-pick',
            icon: 'plus',
            label: t('palette.action.newTaskPick'),
            keywords: everyLocale('palette.action.newTask'),
            action: /** @type {PaletteAction} */ ({ type: 'mode', mode: 'newTask' }),
          },
        ]
      : []),
    // N29: úkol v řádku s fokusem nebo v otevřeném detailu.
    ...(task
      ? [
          {
            id: 'duplicate-task',
            icon: 'copy',
            label: t('palette.action.duplicateTask'),
            hint: task.title,
            keywords: everyLocale('palette.action.duplicateTask'),
            action: /** @type {PaletteAction} */ ({
              type: 'duplicateTask',
              projectId: task.projectId,
              taskId: task._id,
            }),
          },
        ]
      : []),
    {
      id: 'new-project',
      icon: 'folder',
      label: t('palette.action.newProject'),
      keywords: everyLocale('palette.action.newProject'),
      action: { type: 'newProject' },
    },
    {
      id: 'today',
      icon: 'cal',
      label: t('sidebar.today'),
      keywords: everyLocale('sidebar.today'),
      action: { type: 'navigate', to: '/dnes' },
    },
    {
      id: 'upcoming',
      icon: 'upcoming',
      label: t('sidebar.upcoming'),
      keywords: everyLocale('sidebar.upcoming'),
      action: { type: 'navigate', to: '/nadchazejici' },
    },
    {
      id: 'nodue',
      icon: 'nodue',
      label: t('sidebar.noDue'),
      keywords: everyLocale('sidebar.noDue'),
      action: { type: 'navigate', to: '/bez-terminu' },
    },
    {
      id: 'labels',
      icon: 'tag',
      label: t('sidebar.labels'),
      keywords: everyLocale('sidebar.labels'),
      action: { type: 'navigate', to: '/stitky' },
    },
    {
      id: 'trash',
      icon: 'trash',
      label: t('sidebar.trash'),
      keywords: everyLocale('sidebar.trash'),
      action: { type: 'navigate', to: '/kos' },
    },
    {
      id: 'theme',
      icon: 'sun',
      label: t('palette.action.theme'),
      keywords: everyLocale('theme.label'),
      action: { type: 'mode', mode: 'theme' },
    },
    {
      id: 'language',
      icon: 'globe',
      label: t('palette.action.language'),
      keywords: everyLocale('language.label'),
      action: { type: 'mode', mode: 'language' },
    },
    // Přímé volby se ukážou až při psaní („tmav“, „english“), v prázdné paletě by jen překážely.
    ...(typing ? themeOptions(t, 'main') : []),
    ...(typing ? languageOptions(t, 'main') : []),
  ];
  return actions;
}

/**
 * Položky hlavního režimu.
 * @param {{ query: string, projects: any[], labels?: Array<{ name: string }>, tasks?: any[] | null,
 *   totalTasks?: number, online?: boolean,
 *   currentProjectId?: string | null, task?: { _id: string, title: string, projectId: string } | null,
 *   t: (key: string, params?: Record<string, unknown>) => string }} input
 *   `task` = úkol, který jde duplikovat (N29: řádek s fokusem nebo otevřený detail).
 * @returns {PaletteItem[]}
 */
export function buildMainItems({
  query,
  projects,
  labels = [],
  tasks,
  totalTasks = 0,
  currentProjectId,
  task = null,
  online = true,
  t,
}) {
  const terms = queryTerms(query);
  const typing = terms.length > 0;

  /** @type {PaletteItem[]} */
  const items = [];
  const push = (group, groupLabel, list) => {
    for (const item of list) items.push({ ...item, group, groupLabel });
  };

  if (online) {
    push(
      'actions',
      t('palette.group.actions'),
      ranked(terms, mainActions(projects, currentProjectId, typing, t, task), (a) => [
        a.label,
        a.hint,
        ...a.keywords,
      ]).map(plain),
    );
  }

  push(
    'projects',
    t('palette.group.projects'),
    ranked(terms, projects, (p) => [p.name]).map((project) => {
      const first = online ? eligibleSections(project)[0] : null;
      return {
        id: `project:${project._id}`,
        icon: 'folder',
        label: project.name,
        action: /** @type {PaletteAction} */ ({ type: 'navigate', to: `/p/${project._id}` }),
        alt: first
          ? /** @type {PaletteAction} */ ({
              type: 'newTask',
              projectId: project._id,
              sectionId: first._id,
            })
          : null,
      };
    }),
  );

  // F3: štítky vedou na svůj pohled; bez dotazu jen první, zbytek najde psaní.
  push(
    'labels',
    t('palette.group.labels'),
    ranked(terms, labels, (label) => [label.name])
      .slice(0, LABEL_LIMIT)
      .map((label) => ({
        id: `label:${label.name}`,
        icon: 'tag',
        label: t('palette.label.item', { name: label.name }),
        action: /** @type {PaletteAction} */ ({
          type: 'navigate',
          to: `/stitky/${encodeURIComponent(label.name)}`,
        }),
      })),
  );

  if (typing) {
    const sections = projects.flatMap((project) =>
      (project.sections ?? []).map((section) => ({ project, section })),
    );
    push(
      'sections',
      t('palette.group.sections'),
      ranked(terms, sections, ({ project, section }) => [project.name, section.name])
        .slice(0, SECTION_LIMIT)
        .map(({ project, section }) => ({
          id: `section:${section._id}`,
          icon: 'list',
          label: section.name,
          hintPrefix: t('palette.inProject'),
          hint: project.name,
          action: /** @type {PaletteAction} */ ({
            type: 'section',
            projectId: project._id,
            sectionId: section._id,
          }),
          // Shift+Enter přidá úkol; jen tam, kde to jde (ne do oddílu pro dokončené).
          alt:
            online && eligibleSections(project).some((s) => s._id === section._id)
              ? /** @type {PaletteAction} */ ({
                  type: 'newTask',
                  projectId: project._id,
                  sectionId: section._id,
                })
              : null,
        })),
    );
  }

  if (online && tasks?.length) {
    push(
      'tasks',
      t('palette.group.tasks'),
      tasks.slice(0, TASK_LIMIT).map((task) => {
        const archived = task.context.projectStatus === 'archived' || task.context.sectionArchived;
        const flags = [
          task.done ? t('palette.done') : null,
          archived ? t('palette.archived') : null,
        ]
          .filter(Boolean)
          .join(', ');
        return {
          id: `task:${task._id}`,
          icon: 'check-c',
          label: task.title,
          hintPrefix: t('views.row.location'),
          hint: flags ? `${taskPath(task)} · ${flags}` : taskPath(task),
          action: /** @type {PaletteAction} */ ({
            type: 'navigate',
            to: `/p/${task.projectId}/u/${task._id}`,
          }),
        };
      }),
    );
    if (totalTasks > TASK_LIMIT) {
      push('tasks', t('palette.group.tasks'), [
        {
          id: 'all-results',
          icon: 'search',
          label: t('palette.allResults', { count: totalTasks }),
          action: { type: 'navigate', to: `/hledat?q=${encodeURIComponent(query.trim())}` },
        },
      ]);
    }
  }
  return items;
}

/**
 * Výběr cíle nového úkolu: oddíly aktivních projektů po projektech, otevřený projekt první.
 * @returns {PaletteItem[]}
 */
export function buildTargetItems({ query, projects, currentProjectId }) {
  const terms = queryTerms(query);
  const groups = [];
  for (const project of projects) {
    const projectMatch = matchScore(terms, [project.name]) !== null;
    const sections = eligibleSections(project).filter(
      (section) => projectMatch || matchScore(terms, [section.name]) !== null,
    );
    if (!sections.length) continue;
    const group = { project, sections };
    if (project._id === currentProjectId) groups.unshift(group);
    else groups.push(group);
  }
  return groups.flatMap(({ project, sections }) =>
    sections.map((section) => ({
      id: `target:${section._id}`,
      group: `project:${project._id}`,
      groupLabel: project.name,
      icon: 'plus',
      label: section.name,
      action: /** @type {PaletteAction} */ ({
        type: 'newTask',
        projectId: project._id,
        sectionId: section._id,
      }),
    })),
  );
}

/** Přepínač vzhledu; `current` označí právě platnou volbu. */
export function themeOptions(t, where, current = null) {
  return THEME_OPTIONS.map((option) => ({
    id: `theme:${option.id}`,
    group: 'theme',
    groupLabel: t('palette.group.theme'),
    icon: 'sun',
    label:
      where === 'main'
        ? t('palette.theme.option', { name: t(option.labelKey) })
        : t(option.labelKey),
    hint: option.id === current ? t('palette.current') : undefined,
    keywords: [...everyLocale('theme.label'), ...everyLocale(option.labelKey)],
    action: /** @type {PaletteAction} */ ({ type: 'theme', id: option.id }),
  }));
}

/** Přepínač jazyka. */
export function languageOptions(t, where, current = null) {
  return LANGUAGE_OPTIONS.map((id) => ({
    id: `language:${id}`,
    group: 'language',
    groupLabel: t('palette.group.language'),
    icon: 'globe',
    label:
      where === 'main'
        ? t('palette.language.option', { name: t(`language.${id}`) })
        : t(`language.${id}`),
    hint: id === current ? t('palette.current') : undefined,
    keywords: [...everyLocale('language.label'), ...everyLocale(`language.${id}`)],
    action: /** @type {PaletteAction} */ ({ type: 'language', id }),
  }));
}

/**
 * Položky podrežimů „vzhled“ a „jazyk“ filtrované dotazem.
 * @returns {PaletteItem[]}
 */
export function buildOptionItems({ mode, query, t, current }) {
  const terms = queryTerms(query);
  const all =
    mode === 'theme' ? themeOptions(t, 'mode', current) : languageOptions(t, 'mode', current);
  return ranked(terms, all, (o) => [o.label, ...o.keywords]).map(plain);
}
