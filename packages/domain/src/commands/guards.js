import { DomainError } from '../errors.js';

/** Vrátí projekt, nebo vyhodí NOT_FOUND. */
export function getProject(state, id) {
  const project = state.projects.get(id);
  if (!project) throw new DomainError('NOT_FOUND', `project ${id}`);
  return project;
}

/** Vrátí oddíl, nebo vyhodí NOT_FOUND. */
export function getSection(state, id) {
  const section = state.sections.get(id);
  if (!section) throw new DomainError('NOT_FOUND', `section ${id}`);
  return section;
}

/** Vrátí úkol, nebo vyhodí NOT_FOUND. */
export function getTask(state, id) {
  const task = state.tasks.get(id);
  if (!task) throw new DomainError('NOT_FOUND', `task ${id}`);
  return task;
}

/** I5: archivovaný projekt je jen pro čtení. */
export function assertActive(state, projectId) {
  if (getProject(state, projectId).status !== 'active') {
    throw new DomainError('PROJECT_ARCHIVED', `project ${projectId}`);
  }
}

/** Časová razítka nového dokumentu. */
export const stamps = (iso) => ({ createdAt: iso, updatedAt: iso });
