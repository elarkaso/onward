import {
  SEARCH_LIMITS,
  addDays,
  compareLabels,
  compareRank,
  searchTerms,
  snippet,
  termPattern,
} from '@onward/domain';
import { READ_OPTIONS } from '../db/mongo.js';
import { WITHOUT_NOTE, compareByPlace, withContext } from './task-context.js';

/** Nejvýš tolik úkolů v jednom pohledu (osobní měřítko; víc by stejně nikdo neprošel). */
const VIEW_LIMIT = 500;

/**
 * N4: otevřené úkoly všech úrovní s termínem v rozsahu `(after, until]`, jen z aktivních
 * projektů a oddílů (archiv je jen pro čtení). Používá index `{ownerId, done, due}`.
 *
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, after: string | null, until: string }} range data `YYYY-MM-DD`
 */
export async function dueTasks(db, { ownerId, after, until }) {
  const due = after === null ? { $ne: null, $lte: until } : { $gt: after, $lte: until };
  const result = await openTasks(db, ownerId, { due });
  result.tasks.sort((a, b) => a.due.localeCompare(b.due) || compareByPlace(a, b));
  return result;
}

/**
 * N27: otevřené úkoly všech úrovní bez termínu z aktivních projektů a oddílů, v pořadí projektu,
 * oddílu a úkolu. Stejný index `{ownerId, done, due}` (`due: null`) a limit jako N4.
 *
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string }} params
 */
export async function noDueTasks(db, { ownerId }) {
  const result = await openTasks(db, ownerId, { due: null });
  result.tasks.sort(compareByPlace);
  return result;
}

/**
 * F3: otevřené úkoly všech úrovní se štítkem z aktivních projektů a oddílů, v pořadí projektu,
 * oddílu a úkolu. Index `{ownerId, labels, done}`, limit jako N4.
 *
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, label: string }} params štítek už normalizovaný
 */
export async function labelTasks(db, { ownerId, label }) {
  const result = await openTasks(db, ownerId, { labels: label });
  result.tasks.sort(compareByPlace);
  return result;
}

/**
 * F3: štítky účtu s počty, abecedně. `open` = otevřené úkoly v aktivních projektech a oddílech
 * (jako pohled štítku), `total` = všechny úkoly se štítkem (i hotové a v archivu). Štítků je
 * nejvýš kvóta `labels`; agregace čte jen úkoly se štítky.
 *
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @returns {Promise<Array<{ name: string, open: number, total: number }>>}
 */
export async function labelSummaries(db, ownerId) {
  const { projectIds, archivedSectionIds } = await activeScope(db, ownerId);
  const groups = await db
    .collection('tasks')
    .aggregate(
      [
        { $match: { ownerId, labels: { $exists: true } } },
        { $project: { labels: 1, done: 1, projectId: 1, sectionId: 1 } },
        { $unwind: '$labels' },
        {
          $group: {
            _id: '$labels',
            total: { $sum: 1 },
            open: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$done', false] },
                      { $in: ['$projectId', projectIds] },
                      { $not: [{ $in: ['$sectionId', archivedSectionIds] }] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ],
      READ_OPTIONS,
    )
    .toArray();
  return groups
    .map(({ _id, open, total }) => ({ name: String(_id), open, total }))
    .sort((a, b) => compareLabels(a.name, b.name));
}

/**
 * Id aktivních projektů a archivovaných oddílů vlastníka (N16: úkoly archivovaných oddílů jsou
 * jen pro čtení a v pohledech se neukazují).
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 */
async function activeScope(db, ownerId) {
  const [active, archived] = await Promise.all([
    db
      .collection('projects')
      .find({ ownerId, status: 'active' }, { projection: { _id: 1 }, ...READ_OPTIONS })
      .toArray(),
    db
      .collection('sections')
      .find({ ownerId, archivedAt: { $ne: null } }, { projection: { _id: 1 }, ...READ_OPTIONS })
      .toArray(),
  ]);
  return {
    projectIds: active.map((project) => project._id),
    archivedSectionIds: archived.map((section) => section._id),
  };
}

/**
 * Otevřené úkoly s podmínkou (termín, F3 štítek) z aktivních projektů mimo archivované oddíly
 * (N16), nejvýš `VIEW_LIMIT`, s kontextem a bez poznámek. Pořadí určí volající.
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {Record<string, unknown>} match podmínka MongoDB (`due`, `labels`)
 */
async function openTasks(db, ownerId, match) {
  const { projectIds, archivedSectionIds } = await activeScope(db, ownerId);
  if (projectIds.length === 0) return { tasks: [], truncated: false };

  const found = await db
    .collection('tasks')
    .aggregate(
      [
        {
          $match: {
            ownerId,
            done: false,
            ...match,
            projectId: { $in: projectIds },
            sectionId: { $nin: archivedSectionIds },
          },
        },
        { $limit: VIEW_LIMIT + 1 },
        ...WITHOUT_NOTE,
      ],
      READ_OPTIONS,
    )
    .toArray();

  const tasks = await withContext(db, ownerId, found.slice(0, VIEW_LIMIT));
  return { tasks, truncated: found.length > VIEW_LIMIT };
}

/**
 * N5: hledání v názvu a poznámce úkolů všech projektů (i archivovaných).
 * Každé slovo dotazu musí být v názvu NEBO v poznámce; nezáleží na velikosti
 * písmen ani diakritice.
 *
 * Řazení podle relevance: shoda v názvu > jen v poznámce, otevřené > hotové,
 * aktivní projekt > archiv, potom pořadí v projektu.
 *
 * N24: `open` = jen otevřené úkoly. Filtr je součástí dotazu, takže platí pro počty, `total`
 * i výběr nejlepších výsledků (ne až pro zobrazenou stránku).
 *
 * TS42: relevanci počítá databáze nad VŠEMI shodami; `total` je přesný počet shod. Do API jdou
 * jen počty shod po skupinách (skóre bez projektu × oddíl), ne úkoly: skupiny API seřadí podle
 * relevance a pořadí projektu a oddílu a druhý dotaz z vybraných skupin vrátí nejlepší úkoly.
 * Cena odpovídá dotazu bez shody, který také projde všechny úkoly účtu (nejvýš kvóta `tasks`).
 *
 * F3: filtry štítku, priority a termínu jsou také součástí dotazu (jako N24), takže platí pro
 * `total` i výběr nejlepších výsledků. S filtrem jde hledat i bez slov: výsledky jsou pak všechny
 * úkoly, které filtrům odpovídají (otevřené před hotovými, aktivní projekty před archivem).
 *
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, query: string, open?: boolean, label?: string,
 *   priority?: string, due?: typeof import('@onward/domain').SEARCH_DUE_FILTERS[number],
 *   today: string }} params `label` normalizovaný, `today` = místní dnešek klienta (filtr `due`)
 */
export async function searchTasks(
  db,
  { ownerId, query, open = false, label, priority, due, today },
) {
  const terms = searchTerms(query);
  const conditions = {
    ...(open && { done: false }),
    ...(label && { labels: label }),
    ...(priority && { priority }),
    ...(due && dueCondition(due, today)),
  };
  if (terms.length === 0 && Object.keys(conditions).length === 0) {
    return { terms, tasks: [], total: 0 };
  }

  const patterns = terms.map((term) => termPattern(term));
  const filter = {
    ownerId,
    ...conditions,
    ...(patterns.length > 0 && {
      $and: patterns.map((regex) => ({
        $or: [
          { title: { $regex: regex, $options: 'i' } },
          { note: { $regex: regex, $options: 'i' } },
        ],
      })),
    }),
  };
  // Skóre bez projektu: 4 za každé slovo v názvu, 2 za otevřený úkol (+1 za aktivní projekt níž).
  const base = {
    $add: [
      ...patterns.map((regex) => ({
        $cond: [{ $regexMatch: { input: '$title', regex, options: 'i' } }, 4, 0],
      })),
      { $cond: ['$done', 0, 2] },
    ],
  };
  const tasksCollection = db.collection('tasks');
  // TS14: regulární výraz vyhodnotí databáze; do API nejdou úkoly ani poznámky.
  const counts = await tasksCollection
    .aggregate(
      [
        { $match: filter },
        {
          $group: {
            _id: { base, projectId: '$projectId', sectionId: '$sectionId' },
            count: { $sum: 1 },
          },
        },
      ],
      READ_OPTIONS,
    )
    .toArray();
  if (counts.length === 0) return { terms, tasks: [], total: 0 };

  const idsOf = (key) => [...new Set(counts.map((group) => group._id[key]))];
  const [projectDocs, sectionDocs] = await Promise.all([
    db
      .collection('projects')
      .find(
        { ownerId, _id: { $in: idsOf('projectId') } },
        { projection: { rank: 1, status: 1 }, ...READ_OPTIONS },
      )
      .toArray(),
    db
      .collection('sections')
      .find(
        { ownerId, _id: { $in: idsOf('sectionId') } },
        { projection: { rank: 1 }, ...READ_OPTIONS },
      )
      .toArray(),
  ]);
  const projects = new Map(projectDocs.map((project) => [project._id, project]));
  const sections = new Map(sectionDocs.map((section) => [section._id, section]));
  // Stejné pořadí jako compareByPlace: projekt, oddíl (úkol uvnitř skupiny řadí druhý dotaz).
  const groups = counts
    .map(({ _id: { base: score, projectId, sectionId }, count }) => {
      const project = projects.get(projectId);
      return {
        score: score + ((project?.status ?? 'active') === 'active' ? 1 : 0),
        base: score,
        count,
        project: { rank: String(project?.rank ?? ''), _id: projectId },
        section: { rank: String(sections.get(sectionId)?.rank ?? ''), _id: sectionId },
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score || compareRank(a.project, b.project) || compareRank(a.section, b.section),
    );

  // Nejlepší skupiny, dokud nepokryjí počet zobrazených výsledků (poslední jen zčásti).
  const limit = SEARCH_LIMITS.results;
  const chosen = [];
  for (let covered = 0; covered < limit && chosen.length < groups.length;) {
    covered += groups[chosen.length].count;
    chosen.push(groups[chosen.length]);
  }
  const top = await tasksCollection
    .aggregate(
      [
        { $match: { ...filter, sectionId: { $in: chosen.map((g) => g.section._id) } } },
        {
          $project: {
            rank: 1,
            group: {
              $switch: {
                branches: chosen.map((group, index) => ({
                  case: {
                    $and: [{ $eq: ['$sectionId', group.section._id] }, { $eq: [base, group.base] }],
                  },
                  then: index,
                })),
                default: null,
              },
            },
          },
        },
        { $match: { group: { $ne: null } } },
        { $sort: { group: 1, rank: 1, _id: 1 } },
        { $limit: limit },
        { $project: { _id: 1 } },
      ],
      READ_OPTIONS,
    )
    .toArray();

  // Poznámka může mít 20 000 znaků: čtou se jen poznámky zobrazených výsledků a posílá se
  // jen úryvek kolem shody.
  const ids = top.map((task) => task._id);
  const found = await tasksCollection.find({ ownerId, _id: { $in: ids } }, READ_OPTIONS).toArray();
  const noteById = new Map(
    found.map(({ _id, note }) => [_id, typeof note === 'string' ? note : '']),
  );
  const docs = found.map(({ note, ...task }) => ({
    ...task,
    hasNote: typeof note === 'string' && note.length > 0,
  }));
  const order = new Map(ids.map((id, index) => [id, index]));
  const tasks = (await withContext(db, ownerId, docs))
    .sort((a, b) => order.get(a._id) - order.get(b._id))
    .map((task) => {
      const note = noteById.get(task._id) ?? '';
      return { ...task, noteSnippet: note ? snippet(note, terms) : null };
    });
  return { terms, tasks, total: counts.reduce((sum, group) => sum + group.count, 0) };
}

/**
 * F3: filtr termínu hledání (`SEARCH_DUE_FILTERS`). Porovnání řetězců `YYYY-MM-DD`; `null`
 * (bez termínu) se s řetězcem v MongoDB neporovnává, takže `$lt` ani rozsah ho nezahrnou.
 * @param {typeof import('@onward/domain').SEARCH_DUE_FILTERS[number]} due
 * @param {string} today
 */
function dueCondition(due, today) {
  switch (due) {
    case 'overdue':
      return { due: { $lt: today } };
    case 'today':
      return { due: today };
    case 'week':
      return { due: { $gte: today, $lte: addDays(today, 6) } };
    default:
      return { due: null };
  }
}
