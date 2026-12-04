import { rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { projectsByStatus } from '../tree.js';
import { assertActive, getProject, stamps } from './guards.js';

/**
 * Názvy, které vytváří aplikace sama (data, ne rozhraní): oddíl nového projektu (I1),
 * položky bez názvu a projekt z importu. Klient posílá jazyk uživatele (N8);
 * data pak zůstávají v jazyce, ve kterém vznikla.
 */
export const DEFAULT_NAMES = {
  cs: { section: 'Úkoly', untitled: 'Bez názvu', importedProject: 'Import' },
  en: { section: 'Tasks', untitled: 'Untitled', importedProject: 'Import' },
};

/** Název oddílu, se kterým vzniká každý projekt, když klient neurčí jiný (I1). */
export const DEFAULT_SECTION_NAME = DEFAULT_NAMES.cs.section;

/**
 * UC-01: nový projekt na konci aktivních projektů a s oddílem „Úkoly“ (I1).
 * Stav musí obsahovat všechny projekty vlastníka (kvůli pořadí).
 */
export function createProject(state, { id, sectionId, name, sectionName }, now) {
  const iso = now.toISOString();
  const active = projectsByStatus(state.projects.values(), 'active');
  return new ChangeSet()
    .upsert('projects', {
      _id: id,
      name,
      rank: rankAfter(active, undefined),
      status: 'active',
      archivedAt: null,
      rev: 0,
      ...stamps(iso),
    })
    .upsert('sections', {
      _id: sectionId,
      projectId: id,
      name: sectionName ?? DEFAULT_SECTION_NAME,
      rank: rankAfter([], undefined),
      collapsed: false,
      ...stamps(iso),
    })
    .toJSON();
}

/** UC-12: přejmenování (I5, I6). */
export function renameProject(state, { id, name }, now) {
  assertActive(state, id);
  const project = getProject(state, id);
  return new ChangeSet()
    .upsert('projects', { ...project, name, updatedAt: now.toISOString() })
    .toJSON();
}

/** UC-12: ruční pořadí v navigaci (jen mezi aktivními projekty). */
export function moveProject(state, { id, afterId }, now) {
  assertActive(state, id);
  const project = getProject(state, id);
  const siblings = projectsByStatus(state.projects.values(), 'active').filter((p) => p._id !== id);
  return new ChangeSet()
    .upsert('projects', {
      ...project,
      rank: rankAfter(siblings, afterId),
      updatedAt: now.toISOString(),
    })
    .toJSON();
}

/** UC-11: archivace. Pořadí zůstává, obnovený projekt se vrátí na své místo. */
export function archiveProject(state, { id }, now) {
  const project = getProject(state, id);
  const iso = now.toISOString();
  return new ChangeSet()
    .upsert('projects', { ...project, status: 'archived', archivedAt: iso, updatedAt: iso })
    .toJSON();
}

/** UC-11: obnovení z archivu. */
export function restoreProject(state, { id }, now) {
  const project = getProject(state, id);
  return new ChangeSet()
    .upsert('projects', {
      ...project,
      status: 'active',
      archivedAt: null,
      updatedAt: now.toISOString(),
    })
    .toJSON();
}

/** UC-11: trvalé smazání projektu se všemi oddíly a úkoly. */
export function deleteProject(state, { id }) {
  getProject(state, id);
  const changes = new ChangeSet().remove('projects', id);
  for (const section of state.sections.values()) {
    if (section.projectId === id) changes.remove('sections', section._id);
  }
  for (const task of state.tasks.values()) {
    if (task.projectId === id) changes.remove('tasks', task._id);
  }
  return changes.toJSON();
}
