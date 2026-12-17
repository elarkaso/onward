import {
  applyChanges,
  compareRank,
  localDateString,
  projectProgress,
  sectionsOf,
} from '@onward/domain';
import { keys } from './keys.js';

/** Odstraní z projektové cache dokumenty jiných projektů (po přesunu mezi projekty). Vrací stejný stav, když není co mazat. */
export function pruneToProject(state, projectId) {
  const foreign = (doc) => doc.projectId !== projectId;
  const foreignProject = (doc) => doc._id !== projectId;
  const prune = (map, isForeign) => {
    let out = map;
    for (const [id, doc] of map) {
      if (!isForeign(doc)) continue;
      if (out === map) out = new Map(map);
      out.delete(id);
    }
    return out;
  };
  const projects = prune(state.projects, foreignProject);
  const sections = prune(state.sections, foreign);
  const tasks = prune(state.tasks, foreign);
  if (projects === state.projects && sections === state.sections && tasks === state.tasks)
    return state;
  return { projects, sections, tasks };
}

/** Projektový stav z cache, nebo `undefined`. */
export const projectStateOf = (queryClient, projectId) =>
  queryClient.getQueryData(keys.project(projectId));

/** Najde id projektu, kterého se příkaz týká (z cache projektů). */
export function locateProjectId(queryClient, type, input) {
  if (type.startsWith('project.')) return input.id;
  if (type === 'section.create') return input.projectId;
  const states = queryClient.getQueriesData({ queryKey: ['project'] });
  const collection = type.startsWith('section.') ? 'sections' : 'tasks';
  // F4: hromadné příkazy (`ids`) patří projektu vybraných úkolů (doména hlídá, že je jeden).
  const id = type === 'task.create' ? input.sectionId : (input.id ?? input.ids?.[0]);
  const lookup = type === 'task.create' ? 'sections' : collection;
  for (const [, state] of states) {
    const doc = state?.[lookup]?.get(id);
    if (doc) return doc.projectId;
  }
  return undefined;
}

/** Souhrn projektu → čistý dokument projektu. */
export const stripSummary = ({ stats: _stats, sections: _sections, ...project }) => project;

/** Všechny projekty z cachí seznamů (aktivní i archivované) jako mapa id → dokument. */
export function projectDocsFromLists(queryClient) {
  const docs = new Map();
  for (const [, list] of queryClient.getQueriesData({ queryKey: keys.allProjects })) {
    for (const summary of list ?? []) docs.set(summary._id, stripSummary(summary));
  }
  return docs;
}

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

/** Promítne změny projektů do cachí seznamů `['projects', status]`. */
export function applyChangesToLists(queryClient, changes) {
  const upserts = changes.projects?.upsert ?? [];
  const removes = changes.projects?.remove ?? [];
  if (!upserts.length && !removes.length) return;
  const known = new Map();
  for (const [, list] of queryClient.getQueriesData({ queryKey: keys.allProjects })) {
    for (const summary of list ?? []) known.set(summary._id, summary);
  }
  for (const [key, list] of queryClient.getQueriesData({ queryKey: keys.allProjects })) {
    if (!list) continue;
    const status = key[1];
    const byId = new Map(list.map((p) => [p._id, p]));
    for (const id of removes) byId.delete(id);
    for (const doc of upserts) {
      if (doc.status !== status) {
        byId.delete(doc._id);
        continue;
      }
      const prev = byId.get(doc._id) ?? known.get(doc._id);
      const sections = (changes.sections?.upsert ?? []).filter((s) => s.projectId === doc._id);
      byId.set(
        doc._id,
        prev
          ? { ...prev, ...doc }
          : {
              ...doc,
              stats: { ...EMPTY_STATS, sections: sections.length },
              ...(status === 'active' ? { sections } : {}),
            },
      );
    }
    queryClient.setQueryData(key, [...byId.values()].sort(compareRank));
  }
}

/** Přepočítá počty v souhrnech projektu v seznamech podle projektového stavu (okamžitá odezva navigace a karet). */
export function patchListStats(queryClient, projectId, state, today = localDateString()) {
  if (!state.projects.has(projectId)) return;
  const { open, done, total } = projectProgress(state, projectId);
  let allTasks = 0;
  let subtasks = 0;
  let dueToday = 0;
  let overdue = 0;
  let nearestDue = null;
  const sections = sectionsOf(state, projectId);
  // N16: úkoly archivovaných oddílů se nepočítají (jako v souhrnu ze serveru).
  const active = new Set(sections.map((s) => s._id));
  for (const task of state.tasks.values()) {
    if (task.projectId !== projectId || !active.has(task.sectionId)) continue;
    allTasks += 1;
    if (task.parentId !== null) subtasks += 1;
    if (task.done || !task.due) continue;
    if (task.due < today) overdue += 1;
    else if (task.due === today) dueToday += 1;
    if (nearestDue === null || task.due < nearestDue) nearestDue = task.due;
  }
  for (const [key, list] of queryClient.getQueriesData({ queryKey: keys.allProjects })) {
    if (!list?.some((p) => p._id === projectId)) continue;
    queryClient.setQueryData(
      key,
      list.map((p) =>
        p._id === projectId
          ? {
              ...p,
              stats: {
                ...p.stats,
                open,
                done,
                total,
                sections: sections.length,
                allTasks,
                subtasks,
                nearestDue,
                dueToday,
                overdue,
              },
              ...(p.sections ? { sections } : {}),
            }
          : p,
      ),
    );
  }
}

/**
 * Sloučí změny ze serveru do cachí uvedených projektů. Dokumenty jiných projektů
 * (po přesunu mezi projekty) se z cache odstraní.
 */
export function mergeServerChanges(queryClient, changes, projectIds) {
  for (const projectId of projectIds) {
    const old = projectStateOf(queryClient, projectId);
    if (!old) continue;
    const next = pruneToProject(applyChanges(old, changes), projectId);
    queryClient.setQueryData(keys.project(projectId), next);
    patchListStats(queryClient, projectId, next);
  }
}

/** Cache pohledů a hledání, které příkaz upravuje u úkolů (TS54). */
const viewRoots = [keys.views, keys.searchAll];

/** Snímek cachí, které příkaz mění, pro vrácení při chybě. */
export function takeSnapshot(queryClient, projectId) {
  return {
    projectId,
    project: projectId ? projectStateOf(queryClient, projectId) : undefined,
    lists: queryClient.getQueriesData({ queryKey: keys.allProjects }),
    views: viewRoots.flatMap((queryKey) => queryClient.getQueriesData({ queryKey })),
  };
}

export function restoreSnapshot(queryClient, snapshot) {
  if (snapshot.projectId) {
    if (snapshot.project)
      queryClient.setQueryData(keys.project(snapshot.projectId), snapshot.project);
    else queryClient.removeQueries({ queryKey: keys.project(snapshot.projectId), exact: true });
  }
  for (const [key, data] of snapshot.lists) queryClient.setQueryData(key, data);
  for (const [key, data] of snapshot.views) queryClient.setQueryData(key, data);
}
