/**
 * @typedef {{ _id: string, name: string, rank: string, status: 'active' | 'archived',
 *   archivedAt: string | null, rev: number, createdAt: string, updatedAt: string,
 *   view?: 'list' | 'board', doneSectionId?: string | null }} Project
 *   `view` N14, `doneSectionId` N16 (chybí u dokumentů z doby před nimi)
 * @typedef {{ _id: string, projectId: string, name: string, rank: string, collapsed: boolean,
 *   archivedAt?: string | null, createdAt: string, updatedAt: string }} Section
 *   `archivedAt` N16
 * @typedef {{ _id: string, projectId: string, sectionId: string, parentId: string | null,
 *   rank: string, title: string, done: boolean, doneAt: string | null,
 *   priority: 'none' | 'low' | 'medium' | 'high', due: string | null, note: string,
 *   doneFromSectionId?: string | null, repeat?: import('./repeat.js').Repeat | null,
 *   labels?: string[], createdAt: string, updatedAt: string }} Task
 *   `doneFromSectionId` N16, `repeat` F2 (pravidlo opakování, s termínem), `labels` F3 (štítky
 *   abecedně; úkol bez štítků pole nemá)
 *
 * Stav, nad kterým běží příkazy: jeden nebo víc projektů s oddíly a úkoly.
 * Mapy jsou neměnné: změna vždy vytvoří nový objekt stavu.
 * @typedef {{ projects: Map<string, Project>, sections: Map<string, Section>,
 *   tasks: Map<string, Task> }} ProjectState
 *
 * @typedef {{ upsert: any[], remove: string[] }} CollectionChanges
 * Výsledek příkazu. Chybějící kolekce = beze změny.
 * @typedef {{ projects?: CollectionChanges, sections?: CollectionChanges,
 *   tasks?: CollectionChanges }} Changes
 */

export const COLLECTIONS = /** @type {const} */ (['projects', 'sections', 'tasks']);

/**
 * @param {{ projects?: Project[], sections?: Section[], tasks?: Task[] }} docs
 * @returns {ProjectState}
 */
export function createState({ projects = [], sections = [], tasks = [] } = {}) {
  return {
    projects: new Map(projects.map((d) => [d._id, d])),
    sections: new Map(sections.map((d) => [d._id, d])),
    tasks: new Map(tasks.map((d) => [d._id, d])),
  };
}

/**
 * Promítne změny do stavu. Vrací NOVÝ stav, původní zůstane beze změny
 * (React i TanStack Query tak poznají, že se něco změnilo).
 * @param {ProjectState} state
 * @param {Changes} changes
 * @returns {ProjectState}
 */
export function applyChanges(state, changes) {
  /** @type {Record<string, Map<string, Project | Section | Task>>} kolekce mají různé dokumenty */
  const next = { ...state };
  for (const name of COLLECTIONS) {
    const change = changes[name];
    if (!change || (change.upsert.length === 0 && change.remove.length === 0)) continue;
    const map = new Map(/** @type {Map<string, Project | Section | Task>} */ (state[name]));
    for (const id of change.remove) map.delete(id);
    for (const doc of change.upsert) map.set(doc._id, doc);
    next[name] = map;
  }
  return /** @type {ProjectState} */ (/** @type {unknown} */ (next));
}

/**
 * Sběrač změn používaný příkazy.
 */
export class ChangeSet {
  constructor() {
    /** @type {Record<string, Map<string, any>>} */
    this.upserts = { projects: new Map(), sections: new Map(), tasks: new Map() };
    /** @type {Record<string, Set<string>>} */
    this.removes = { projects: new Set(), sections: new Set(), tasks: new Set() };
  }

  /** @param {'projects'|'sections'|'tasks'} collection */
  upsert(collection, doc) {
    this.upserts[collection].set(doc._id, doc);
    return this;
  }

  /** @param {'projects'|'sections'|'tasks'} collection */
  remove(collection, id) {
    this.upserts[collection].delete(id);
    this.removes[collection].add(id);
    return this;
  }

  /** @returns {Changes} */
  toJSON() {
    /** @type {Changes} */
    const out = {};
    for (const name of COLLECTIONS) {
      const upsert = [...this.upserts[name].values()];
      const remove = [...this.removes[name]];
      if (upsert.length || remove.length) out[name] = { upsert, remove };
    }
    return out;
  }
}

/** Je výsledek příkazu prázdný? */
export function isEmptyChanges(changes) {
  return COLLECTIONS.every((name) => !changes[name]);
}
