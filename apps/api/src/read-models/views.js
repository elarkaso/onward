import { SEARCH_LIMITS, searchTerms, snippet, termPattern } from '@onward/domain';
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
  const active = await db
    .collection('projects')
    .find({ ownerId, status: 'active' }, { projection: { _id: 1 }, ...READ_OPTIONS })
    .toArray();
  if (active.length === 0) return { tasks: [], truncated: false };

  // N16: úkoly archivovaných oddílů jsou jen pro čtení a v pohledech se neukazují.
  const archivedSections = await db
    .collection('sections')
    .find({ ownerId, archivedAt: { $ne: null } }, { projection: { _id: 1 }, ...READ_OPTIONS })
    .toArray();

  const due = after === null ? { $ne: null, $lte: until } : { $gt: after, $lte: until };
  const found = await db
    .collection('tasks')
    .aggregate(
      [
        {
          $match: {
            ownerId,
            done: false,
            due,
            projectId: { $in: active.map((p) => p._id) },
            sectionId: { $nin: archivedSections.map((s) => s._id) },
          },
        },
        { $limit: VIEW_LIMIT + 1 },
        ...WITHOUT_NOTE,
      ],
      READ_OPTIONS,
    )
    .toArray();

  const tasks = await withContext(db, ownerId, found.slice(0, VIEW_LIMIT));
  tasks.sort((a, b) => a.due.localeCompare(b.due) || compareByPlace(a, b));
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
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, query: string }} params
 */
export async function searchTasks(db, { ownerId, query }) {
  const terms = searchTerms(query);
  if (terms.length === 0) return { terms, tasks: [], total: 0 };

  const patterns = terms.map((term) => ({ $regex: termPattern(term), $options: 'i' }));
  const filter = {
    ownerId,
    $and: patterns.map((regex) => ({ $or: [{ title: regex }, { note: regex }] })),
  };
  // Kandidátů může být víc než výsledků; seřadit podle relevance jde až v aplikaci.
  // TS14: regulární výraz vyhodnotí databáze; do API jdou úkoly bez poznámek.
  const found = await db
    .collection('tasks')
    .aggregate([{ $match: filter }, { $limit: VIEW_LIMIT }, ...WITHOUT_NOTE], READ_OPTIONS)
    .toArray();

  const regexes = terms.map((term) => new RegExp(termPattern(term), 'i'));
  const titleHits = (task) => regexes.filter((re) => re.test(task.title)).length;
  const scored = (await withContext(db, ownerId, found)).map((task) => ({
    task,
    score:
      titleHits(task) * 4 + (task.done ? 0 : 2) + (task.context.projectStatus === 'active' ? 1 : 0),
  }));
  scored.sort((a, b) => b.score - a.score || compareByPlace(a.task, b.task));

  // Poznámka může mít 20 000 znaků: posíláme jen úryvek kolem shody a načítáme jen poznámky
  // zobrazených výsledků.
  const shown = scored.slice(0, SEARCH_LIMITS.results).map(({ task }) => task);
  const withNote = shown.filter((task) => task.hasNote).map((task) => task._id);
  const notes = withNote.length
    ? await db
        .collection('tasks')
        .find({ ownerId, _id: { $in: withNote } }, { projection: { note: 1 }, ...READ_OPTIONS })
        .toArray()
    : [];
  const noteById = new Map(notes.map((t) => [t._id, t.note]));
  const tasks = shown.map((task) => {
    const note = noteById.get(task._id);
    return { ...task, noteSnippet: typeof note === 'string' && note ? snippet(note, terms) : null };
  });
  return { terms, tasks, total: found.length };
}
