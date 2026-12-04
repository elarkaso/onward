import { DomainError } from '../errors.js';
import { rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { sectionsOf } from '../tree.js';
import { assertActive, getProject, getSection, stamps } from './guards.js';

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
      ...stamps(now.toISOString()),
    })
    .toJSON();
}

/** UC-12: přejmenování oddílu. */
export function renameSection(state, { id, name }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  return new ChangeSet()
    .upsert('sections', { ...section, name, updatedAt: now.toISOString() })
    .toJSON();
}

/** UC-12: pořadí oddílů v projektu. */
export function moveSection(state, { id, afterId }, now) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  const siblings = sectionsOf(state, section.projectId).filter((s) => s._id !== id);
  return new ChangeSet()
    .upsert('sections', {
      ...section,
      rank: rankAfter(siblings, afterId),
      updatedAt: now.toISOString(),
    })
    .toJSON();
}

/** UC-10: smazání oddílu i s úkoly. Poslední oddíl smazat nejde (I1). */
export function deleteSection(state, { id }) {
  const section = getSection(state, id);
  assertActive(state, section.projectId);
  if (sectionsOf(state, section.projectId).length <= 1) {
    throw new DomainError('LAST_SECTION', `section ${id}`);
  }
  const changes = new ChangeSet().remove('sections', id);
  for (const task of state.tasks.values()) {
    if (task.sectionId === id) changes.remove('tasks', task._id);
  }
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
