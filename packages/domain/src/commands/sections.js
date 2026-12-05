import { DomainError } from '../errors.js';
import { rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { sectionsOf } from '../tree.js';
import { assertActive, assertSectionActive, getProject, getSection, stamps } from './guards.js';

/** UC-02: nový oddíl (výchozí pozice: konec projektu). */
export function createSection(state, { id, projectId, name, afterId }, now) {
  getProject(state, projectId);
  assertActive(state, projectId);
  return new ChangeSet()
    .upsert('sections', {
      _id: id,
      projectId,
      name,
      rank: rankAfter(sectionsOf(state, projectId), afterId),
      collapsed: false,
      archivedAt: null,
      ...stamps(now.toISOString()),
    })
    .toJSON();
}

/** UC-12: přejmenování oddílu. */
export function renameSection(state, { id, name }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  assertSectionActive(state, id);
  return new ChangeSet()
    .upsert('sections', { ...section, name, updatedAt: now.toISOString() })
    .toJSON();
}

/** UC-12: pořadí oddílů v projektu (mezi aktivními oddíly). */
export function moveSection(state, { id, afterId }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  assertSectionActive(state, id);
  const siblings = sectionsOf(state, section.projectId).filter((s) => s._id !== id);
  return new ChangeSet()
    .upsert('sections', {
      ...section,
      rank: rankAfter(siblings, afterId),
      updatedAt: now.toISOString(),
    })
    .toJSON();
}

/** I1 (N16: počítají se jen aktivní oddíly): poslední aktivní oddíl musí zůstat. */
function assertNotLastActive(state, section) {
  if (section.archivedAt) return;
  if (sectionsOf(state, section.projectId).length <= 1) {
    throw new DomainError('LAST_SECTION', `section ${section._id}`);
  }
}

/** N16: oddíl, který zmizí ze zobrazení, přestane být oddílem pro dokončené. */
function releaseDoneSection(state, section, changes, iso) {
  const project = state.projects.get(section.projectId);
  if (project?.doneSectionId === section._id) {
    changes.upsert('projects', { ...project, doneSectionId: null, updatedAt: iso });
  }
}

/** UC-10: smazání oddílu i s úkoly. Poslední aktivní oddíl smazat nejde (I1). */
export function deleteSection(state, { id }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  assertNotLastActive(state, section);
  const changes = new ChangeSet().remove('sections', id);
  for (const task of state.tasks.values()) {
    if (task.sectionId === id) changes.remove('tasks', task._id);
  }
  releaseDoneSection(state, section, changes, now.toISOString());
  return changes.toJSON();
}

/**
 * UC-13: sbalení / rozbalení. Předvolba zobrazení, ne datová změna:
 * nevytváří operaci, nepřeruší „Zpět“ a funguje i v archivu.
 */
export function setSectionCollapsed(state, { id, collapsed }) {
  const section = getSection(state, id);
  return new ChangeSet().upsert('sections', { ...section, collapsed }).toJSON();
}

/**
 * N16: archivace oddílu. Oddíl zmizí ze seznamu, nástěnky, pohledů, počtů i cílů přesunu;
 * úkoly zůstanou jen pro čtení (`SECTION_ARCHIVED`). Poslední aktivní oddíl archivovat nejde (I1).
 */
export function archiveSection(state, { id }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  assertSectionActive(state, id);
  assertNotLastActive(state, section);
  const iso = now.toISOString();
  const changes = new ChangeSet().upsert('sections', {
    ...section,
    archivedAt: iso,
    updatedAt: iso,
  });
  releaseDoneSection(state, section, changes, iso);
  return changes.toJSON();
}

/** N16: obnovení archivovaného oddílu na jeho původní místo (pořadí se při archivaci nemění). */
export function restoreSection(state, { id }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  if (!section.archivedAt) throw new DomainError('VALIDATION', `section ${id} is not archived`);
  return new ChangeSet()
    .upsert('sections', { ...section, archivedAt: null, updatedAt: now.toISOString() })
    .toJSON();
}
