import { compareRank } from '@onward/domain';
import { fromDb } from '../db/mapping.js';
import { READ_OPTIONS, TASK_SUMMARY_INDEX } from '../db/mongo.js';

const EMPTY_STATS = {
  open: 0,
  done: 0,
  total: 0,
  sections: 0,
  allTasks: 0,
  subtasks: 0,
  nearestDue: null,
  dueToday: 0,
  overdue: 0,
};

/**
 * Čtecí model pro S1 (karty), S4 (archiv), navigaci a D3 (cíle přesunu).
 * Jedna agregace přes úkoly vlastníka seskupená po projektech (architektura 2.6).
 *
 * @param {import('mongodb').Db} db
 * @param {{ ownerId: string, status: 'active' | 'archived', today: string, includeSections: boolean }} params
 */
export async function projectSummaries(db, { ownerId, status, today, includeSections }) {
  const projects = await db
    .collection('projects')
    .find({ ownerId, status }, READ_OPTIONS)
    .sort({ rank: 1, _id: 1 })
    .toArray();
  if (projects.length === 0) return [];
  const ids = projects.map((p) => p._id);

  // N16: archivované oddíly (a jejich úkoly) se do počtů ani do cílů přesunu nepočítají.
  const sections = await db
    .collection('sections')
    .find({ ownerId, projectId: { $in: ids } }, READ_OPTIONS)
    .toArray();
  const archivedIds = sections.filter((s) => s.archivedAt).map((s) => s._id);

  const taskStats = await taskStatsCursor(db, {
    ownerId,
    projectIds: ids,
    archivedSectionIds: archivedIds,
    today,
  }).toArray();

  const statsById = new Map(taskStats.map(({ _id, ...s }) => [_id, s]));
  const sectionsById = new Map();
  for (const section of sections) {
    if (section.archivedAt) continue;
    const list = sectionsById.get(section.projectId) ?? [];
    list.push(fromDb(section));
    sectionsById.set(section.projectId, list);
  }

  return projects.map((doc) => {
    const project = fromDb(doc);
    const projectSections = (sectionsById.get(project._id) ?? []).sort(compareRank);
    const stats = {
      ...EMPTY_STATS,
      ...statsById.get(project._id),
      sections: projectSections.length,
    };
    stats.total = stats.open + stats.done;
    return includeSections
      ? { ...project, stats, sections: projectSections }
      : { ...project, stats };
  });
}

/**
 * TS47: počty úkolů po projektech. Agregace čte jen pole z `TASK_SUMMARY_INDEX` (a ten vynutí
 * `hint`), takže plán nemá fázi FETCH a nenačítá poznámky ani ostatní pole úkolů. Při změně
 * polí, která `taskStatsPipeline` čte, upravit i index.
 *
 * @param {import('mongodb').Db} db
 * @param {Parameters<typeof taskStatsPipeline>[0]} params
 */
export function taskStatsCursor(db, params) {
  return db
    .collection('tasks')
    .aggregate(taskStatsPipeline(params), { ...READ_OPTIONS, hint: TASK_SUMMARY_INDEX });
}

/**
 * @param {{ ownerId: string, projectIds: string[], archivedSectionIds: string[], today: string }} params
 */
function taskStatsPipeline({ ownerId, projectIds, archivedSectionIds, today }) {
  const isTop = { $eq: ['$parentId', null] };
  const isOpen = { $eq: ['$done', false] };
  const hasDue = { $ne: ['$due', null] };
  const count = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
  return [
    {
      $match: {
        ownerId,
        projectId: { $in: projectIds },
        sectionId: { $nin: archivedSectionIds },
      },
    },
    {
      $group: {
        _id: '$projectId',
        open: count({ $and: [isTop, isOpen] }),
        done: count({ $and: [isTop, { $eq: ['$done', true] }] }),
        allTasks: { $sum: 1 },
        subtasks: count({ $not: [isTop] }),
        // $min ignoruje null, takže dostaneme nejbližší termín otevřených úkolů.
        nearestDue: { $min: { $cond: [{ $and: [isOpen, hasDue] }, '$due', null] } },
        dueToday: count({ $and: [isOpen, { $eq: ['$due', today] }] }),
        // Pozor: v BSON je null < řetězec, proto nejdřív hasDue.
        overdue: count({ $and: [isOpen, hasDue, { $lt: ['$due', today] }] }),
      },
    },
  ];
}
