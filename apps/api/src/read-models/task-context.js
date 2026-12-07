import { compareRank } from '@onward/domain';
import { fromDb } from '../db/mapping.js';
import { READ_OPTIONS } from '../db/mongo.js';

/**
 * Konec agregace úkolů pro seznamy: místo poznámky (až 20 000 znaků, ~60 kB) jen `hasNote`.
 * TS14: pohled se 500 úkoly tak nepřenáší z databáze desítky MB poznámek.
 */
export const WITHOUT_NOTE = [
  { $addFields: { hasNote: { $gt: [{ $strLenBytes: { $ifNull: ['$note', ''] } }, 0] } } },
  { $unset: 'note' },
];

/**
 * Úkoly z pohledů a vyhledávání se zobrazují mimo svůj projekt, proto potřebují
 * „kontext“: kde leží (projekt › oddíl › rodiče) a ukazatel `n/m` pod-úkolů.
 *
 * Výstup: `{ ...task, hasNote, context: { projectName, projectStatus, sectionName,
 *   sectionArchived, parents },
 * progress }`. Poznámka se do seznamů neposílá, stačí vědět, že existuje.
 *
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {any[]} tasks dokumenty z DB bez poznámky, s `hasNote` (`WITHOUT_NOTE`)
 */
export async function withContext(db, ownerId, tasks) {
  if (tasks.length === 0) return [];
  const projectIds = [...new Set(tasks.map((t) => t.projectId))];
  const sectionIds = [...new Set(tasks.map((t) => t.sectionId))];

  const projects = await db
    .collection('projects')
    .find(
      { ownerId, _id: { $in: projectIds } },
      { projection: { name: 1, status: 1, rank: 1 }, ...READ_OPTIONS },
    )
    .toArray();
  const sections = await db
    .collection('sections')
    .find(
      { ownerId, _id: { $in: sectionIds } },
      { projection: { name: 1, rank: 1, archivedAt: 1 }, ...READ_OPTIONS },
    )
    .toArray();

  // Předci: po úrovních nahoru, dokud nějaký rodič chybí (hloubka bývá 1–3).
  const titles = new Map(tasks.map((t) => [t._id, { title: t.title, parentId: t.parentId }]));
  let missing = [...new Set(tasks.map((t) => t.parentId).filter((id) => id && !titles.has(id)))];
  while (missing.length) {
    const parents = await db
      .collection('tasks')
      .find(
        { ownerId, _id: { $in: missing } },
        { projection: { title: 1, parentId: 1 }, ...READ_OPTIONS },
      )
      .toArray();
    for (const p of parents) titles.set(p._id, { title: p.title, parentId: p.parentId });
    missing = [...new Set(parents.map((p) => p.parentId).filter((id) => id && !titles.has(id)))];
  }

  // `n/m`: přímé děti nalezených úkolů.
  const children = await db
    .collection('tasks')
    .aggregate(
      [
        { $match: { ownerId, parentId: { $in: tasks.map((t) => t._id) } } },
        {
          $group: {
            _id: '$parentId',
            total: { $sum: 1 },
            done: { $sum: { $cond: ['$done', 1, 0] } },
          },
        },
      ],
      READ_OPTIONS,
    )
    .toArray();

  const projectById = new Map(projects.map((p) => [p._id, p]));
  const sectionById = new Map(sections.map((s) => [s._id, s]));
  const progressById = new Map(children.map((c) => [c._id, { done: c.done, total: c.total }]));

  return tasks.map((task) => {
    const parents = [];
    for (let id = task.parentId; id; id = titles.get(id)?.parentId ?? null) {
      parents.unshift(titles.get(id)?.title ?? '…');
    }
    const project = projectById.get(task.projectId);
    const section = sectionById.get(task.sectionId);
    const { hasNote, ...doc } = fromDb(task);
    return {
      ...doc,
      hasNote,
      context: {
        projectName: project?.name ?? '',
        projectStatus: project?.status ?? 'active',
        projectRank: project?.rank ?? '',
        sectionName: section?.name ?? '',
        sectionRank: section?.rank ?? '',
        // N16: úkol v archivovaném oddílu je jen pro čtení (jako v archivovaném projektu).
        sectionArchived: Boolean(section?.archivedAt),
        parents,
      },
      progress: progressById.get(task._id) ?? null,
    };
  });
}

/** Pořadí v rámci stejného termínu: projekt, oddíl, úkol (jako v navigaci a v S2). */
export function compareByPlace(a, b) {
  return (
    compareRank(
      { rank: a.context.projectRank, _id: a.projectId },
      { rank: b.context.projectRank, _id: b.projectId },
    ) ||
    compareRank(
      { rank: a.context.sectionRank, _id: a.sectionId },
      { rank: b.context.sectionRank, _id: b.sectionId },
    ) ||
    compareRank(a, b)
  );
}
