import { addDays, ancestorIds, childProgress, compareRank } from '@onward/domain';
import { keys } from './keys.js';

/**
 * Data pohledů „Dnes“ a „Nadcházející“ a hledání v cache TanStack Query (TS53, TS54).
 * Obsahují úkoly s kontextem (projekt › oddíl › rodiče), který projektový stav nemá. Cache
 * pohledů proto nejde odvodit z `ProjectState`; příkazy ji upravují samostatně a po
 * dokončení fronty ji přepíše server (`invalidateDerived`).
 */

/**
 * Pořadí v rámci stejného termínu: projekt, oddíl, úkol (jako `compareByPlace` na serveru).
 * N27: úkoly bez termínu (`due: null`) jen podle místa.
 */
function compareByPlace(a, b) {
  return (
    (a.due ?? '').localeCompare(b.due ?? '') ||
    compareRank(
      { rank: a.context.projectRank ?? '', _id: a.projectId },
      { rank: b.context.projectRank ?? '', _id: b.projectId },
    ) ||
    compareRank(
      { rank: a.context.sectionRank ?? '', _id: a.sectionId },
      { rank: b.context.sectionRank ?? '', _id: b.sectionId },
    ) ||
    compareRank(a, b)
  );
}

/**
 * Patří řádek (nebo nový dokument úkolu) do pohledu s klíčem `key`? Rozsah „Dnes“ /
 * „Nadcházející“ podle termínu, N27 bez termínu, F3 pohled štítku (`['views', 'label', název]`)
 * podle štítků úkolu.
 */
const inRange = (key, data, { due, labels }) => {
  const name = key[1];
  if (name === 'label') return Boolean(labels?.includes(key[2]));
  if (name === 'nodue') return !due;
  return (
    Boolean(due) && (name === 'today' ? due <= data.today : due > data.today && due <= data.until)
  );
};

/** Pořadí řádků pohledu: štítek bez termínu (jen podle místa), ostatní jako `compareByPlace`. */
const compareInView = (name) =>
  name === 'label'
    ? (a, b) => compareByPlace({ ...a, due: null }, { ...b, due: null })
    : compareByPlace;

// ---------------------------------------------------------------------------------------------
// TS53: pohled nového dne odvozený z uložených dat předchozího dne
// ---------------------------------------------------------------------------------------------

/**
 * Pohled pro datum, které ještě nemá v cache vlastní klíč (půlnoc, nebo první otevření ráno
 * v PWA bez sítě), odvozený z nejnovějších uložených dat téhož pohledu.
 *
 * Proč z pohledů a ne z uložených projektů: projektový stav se ukládá jen pro projekty, které
 * uživatel otevřel; pohled „Dnes“ ukazuje úkoly ze všech. Data pohledu jsou úplná (až na
 * `truncated`) k okamžiku svého stažení a kontext řádků (projekt › oddíl) už obsahují.
 *
 * - „Dnes“: úkoly s termínem ≤ nové dnešek. Z posledního „Dnes“ (po termínu + dříve „dnes“) a z těch
 *   „Nadcházejících“, které nejsou starší: úkol s termínem mezi starým a novým dnem tak nechybí.
 *   Starší „Nadcházející“ se nepoužijí, mohly by vrátit mezitím dokončený úkol. Bez uloženého
 *   „Dnes“ se pohled neodvodí: z „Nadcházejících“ samotných by chyběly úkoly po termínu.
 * - „Nadcházející“: úkoly z posledního pohledu stejného rozsahu (jinak jiného), oříznuté na
 *   okno nového dne. Konec okna za původním koncem data neobsahují; to se doplní po připojení.
 *
 * Dokončené úkoly se vynechají (čerstvý pohled je nemá). Výsledek má `derivedFrom` (datum, ze
 * kterého vznikl), podle něj stránka ukáže, že jde o uložená data. Po načtení ze serveru
 * `derivedFrom` zmizí.
 *
 * N27: „Bez termínu“ na datu nezávisí, jeho klíč se o půlnoci nemění: nic se neodvozuje.
 *
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {'today' | 'upcoming' | 'nodue'} name
 * @param {{ today: string, days?: number }} range
 * @returns {{ data: any, updatedAt: number } | undefined}
 */
export function deriveView(queryClient, name, { today, days }) {
  if (name === 'nodue') return undefined;
  const sources = queryClient
    .getQueryCache()
    .findAll({ queryKey: keys.views })
    .map((q) => ({
      key: q.queryKey,
      data: /** @type {any} */ (q.state.data),
      updatedAt: q.state.dataUpdatedAt,
    }))
    .filter(({ data }) => data?.tasks && data.today < today)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const open = (tasks, keep) => tasks.filter((task) => !task.done && keep(task.due));

  if (name === 'today') {
    const base = sources.find((s) => s.key[1] === 'today');
    if (!base) return undefined;
    const rows = new Map(
      open(base.data.tasks, (due) => Boolean(due) && due <= today).map(rowEntry),
    );
    for (const source of sources) {
      if (source.key[1] !== 'upcoming' || source.updatedAt < base.updatedAt) continue;
      for (const task of open(source.data.tasks, (due) => Boolean(due) && due <= today)) {
        if (!rows.has(task._id)) rows.set(task._id, task);
      }
    }
    return {
      updatedAt: base.updatedAt,
      data: {
        today,
        tasks: [...rows.values()].sort(compareByPlace),
        truncated: Boolean(base.data.truncated),
        derivedFrom: base.data.derivedFrom ?? base.data.today,
      },
    };
  }

  const candidates = sources.filter((s) => s.key[1] === 'upcoming');
  const base = candidates.find((s) => s.key[3] === days) ?? candidates[0];
  if (!base || days === undefined) return undefined;
  const until = addDays(today, days);
  return {
    updatedAt: base.updatedAt,
    data: {
      today,
      until,
      tasks: open(base.data.tasks, (due) => Boolean(due) && due > today && due <= until).sort(
        compareByPlace,
      ),
      truncated: Boolean(base.data.truncated),
      derivedFrom: base.data.derivedFrom ?? base.data.today,
    },
  };
}

const rowEntry = (task) => [task._id, task];

// ---------------------------------------------------------------------------------------------
// TS54: optimistická změna příkazu v cache pohledů a hledání
// ---------------------------------------------------------------------------------------------

/** Řádky úkolů z pohledů a hledání podle id; nejnovější verze, aby šel řádek přesunout do jiného pohledu. */
function knownRows(queryClient) {
  const rows = new Map();
  for (const root of [keys.views, keys.searchAll]) {
    for (const [, data] of /** @type {[readonly any[], any][]} */ (
      queryClient.getQueriesData({ queryKey: root })
    )) {
      for (const task of data?.tasks ?? []) rows.set(task._id, rows.get(task._id) ?? task);
    }
  }
  return rows;
}

/** Kontext úkolu (kde leží) ze stavu projektu, nebo `undefined`, když stav úkol nezná. */
function contextFromState(state, task) {
  const project = state.projects.get(task.projectId);
  const section = state.sections.get(task.sectionId);
  if (!project || !section) return undefined;
  const parents = [];
  for (const id of ancestorIds(state, task._id).reverse()) {
    const parent = state.tasks.get(id);
    if (!parent) return undefined;
    parents.push(parent.title);
  }
  return {
    projectName: project.name,
    projectStatus: project.status,
    projectRank: project.rank,
    sectionName: section.name,
    sectionRank: section.rank,
    sectionArchived: Boolean(section.archivedAt),
    parents,
  };
}

const progressFromState = (state, id) => {
  const { done, total } = childProgress(state, id);
  return total ? { done, total } : null;
};

/**
 * Řádek pohledu po změně dokumentu úkolu. Kontext a ukazatel `n/m` se berou ze stavu
 * projektu, když ho zná; jinak zůstanou původní (po dokončení fronty je opraví server).
 */
function patchedRow(row, doc, state) {
  const { note, ...fields } = doc ?? {};
  const next = { ...row, ...fields };
  // Úkol bez štítků štítky nemá (pole chybí): z řádku se odebere, co dokument už nenese.
  if (doc && !('labels' in fields)) delete next.labels;
  if (doc && note !== undefined) next.hasNote = note.length > 0;
  if (state?.tasks.has(row._id)) {
    const context = contextFromState(state, state.tasks.get(row._id));
    if (context) next.context = { ...row.context, ...context };
    next.progress = progressFromState(state, row._id);
  }
  return next;
}

/** Úplný řádek pro úkol, který v daném pohledu dosud není (z jiného pohledu, nebo ze stavu). */
function newRow(doc, known, state) {
  const { note, ...fields } = doc;
  const stateTask = state?.tasks.get(doc._id);
  const context = stateTask ? contextFromState(state, stateTask) : undefined;
  if (!known && !context) return undefined;
  const row = {
    ...known,
    ...fields,
    hasNote: note !== undefined ? note.length > 0 : (known?.hasNote ?? false),
    progress: stateTask ? progressFromState(state, doc._id) : (known?.progress ?? null),
    context: { ...known?.context, ...context },
  };
  if (!('labels' in fields)) delete row.labels;
  return row;
}

/**
 * Promítne změny příkazu do cache pohledů („Dnes“, „Nadcházející“, „Bez termínu“, štítek) a hledání, aby řádky
 * i počet „Dnes“ v navigaci reagovaly hned a offline, stejně jako projekty.
 *
 * - dokončený úkol zůstane v pohledu přeškrtnutý (stejně jako po dokončení bez sítě dřív),
 *   po dokončení fronty ho server z pohledu odstraní;
 * - změněný termín přesune úkol mezi „Dnes“, „Nadcházejícími“ a „Bez termínu“ (ve kterém pohledu úkol chybí,
 *   vznikne řádek z jiného pohledu nebo ze stavu projektu);
 * - F3: změna štítků přesune úkol do pohledu štítku (a z něj), řádky v hledání ukážou nové štítky;
 * - smazaný úkol, archivovaný projekt nebo oddíl řádky odstraní;
 * - přejmenování projektu, oddílu a rodiče upraví cestu řádku.
 *
 * Vracená data pohledů se nemění: kde se nic nezměnilo, zůstane stejný objekt.
 *
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {import('@onward/domain').Changes} changes
 * @param {import('@onward/domain').ProjectState} [state] stav projektu PO změně, je-li znám
 */
export function applyChangesToViews(queryClient, changes, state) {
  const upserts = new Map((changes.tasks?.upsert ?? []).map((doc) => [doc._id, doc]));
  const removedTasks = new Set(changes.tasks?.remove ?? []);
  const projectDocs = new Map((changes.projects?.upsert ?? []).map((doc) => [doc._id, doc]));
  const removedProjects = new Set(changes.projects?.remove ?? []);
  const sectionDocs = new Map((changes.sections?.upsert ?? []).map((doc) => [doc._id, doc]));
  const removedSections = new Set(changes.sections?.remove ?? []);
  if (
    !upserts.size &&
    !removedTasks.size &&
    !projectDocs.size &&
    !removedProjects.size &&
    !sectionDocs.size &&
    !removedSections.size
  ) {
    return;
  }

  const known = upserts.size ? knownRows(queryClient) : new Map();
  /** Řádek, který se změnou přestal patřit do cache (smazaný úkol, projekt nebo oddíl). */
  const gone = (row) =>
    removedTasks.has(row._id) ||
    removedProjects.has(row.projectId) ||
    removedSections.has(row.sectionId);
  /** Pohledy ukazují jen aktivní projekty a oddíly; hledání prochází i archiv. */
  const hidden = (row, isView) =>
    gone(row) ||
    (isView &&
      (projectDocs.get(row.projectId)?.status === 'archived' ||
        Boolean(sectionDocs.get(row.sectionId)?.archivedAt)));

  /** Podle změněných dokumentů upraví cestu řádku (název a pořadí projektu a oddílu). */
  const withPath = (row) => {
    const project = projectDocs.get(row.projectId);
    const section = sectionDocs.get(row.sectionId);
    if (!project && !section) return row;
    return {
      ...row,
      context: {
        ...row.context,
        ...(project && {
          projectName: project.name,
          projectStatus: project.status,
          projectRank: project.rank,
        }),
        ...(section && {
          sectionName: section.name,
          sectionRank: section.rank,
          sectionArchived: Boolean(section.archivedAt),
        }),
      },
    };
  };

  for (const root of [keys.views, keys.searchAll]) {
    for (const [key, data] of /** @type {[readonly any[], any][]} */ (
      queryClient.getQueriesData({ queryKey: root })
    )) {
      if (!Array.isArray(data?.tasks)) continue;
      const isView = root === keys.views;
      const name = key[1];
      let changed = false;
      /** @type {any[]} */
      const tasks = [];
      const present = new Set();
      for (const row of data.tasks) {
        present.add(row._id);
        if (hidden(row, isView)) {
          changed = true;
          continue;
        }
        let next = withPath(row);
        const doc = upserts.get(row._id);
        if (doc) {
          // Přesunutý úkol je ve stavu projektu (před přesunem do jiného projektu `state` obsahuje oba).
          next = patchedRow(next, doc, state);
          // Mimo rozsah pohledu (termín jinam): zmizí. Dokončený v rozsahu zůstane přeškrtnutý.
          if (isView && !inRange(key, data, next)) {
            changed = true;
            continue;
          }
        } else if (state?.tasks.has(row._id)) {
          // Rodič: změnil se počet nebo stav jeho podúkolů, případně název předka.
          const patched = patchedRow(next, undefined, state);
          if (
            patched.progress?.done !== next.progress?.done ||
            patched.progress?.total !== next.progress?.total ||
            patched.context.parents.join('\n') !== next.context.parents.join('\n')
          ) {
            next = patched;
          }
        }
        if (next !== row) changed = true;
        tasks.push(next);
      }
      if (isView) {
        for (const doc of upserts.values()) {
          if (present.has(doc._id) || doc.done || !inRange(key, data, doc)) continue;
          const row = newRow(doc, known.get(doc._id), state);
          if (!row || hidden(row, true)) continue;
          if (row.context.projectStatus === 'archived' || row.context.sectionArchived) continue;
          tasks.push(withPath(row));
          changed = true;
        }
        if (changed) tasks.sort(compareInView(name));
      }
      if (changed) queryClient.setQueryData(key, { ...data, tasks });
    }
  }
}
