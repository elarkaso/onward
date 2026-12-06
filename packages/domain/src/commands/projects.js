import { compareRank, rankAfter } from '../rank.js';
import { ChangeSet } from '../state.js';
import { projectsByStatus } from '../tree.js';
import { DomainError } from '../errors.js';
import { MAX_NEW_SECTIONS } from '../schemas.js';
import { assertActive, assertSectionActive, getProject, getSection, stamps } from './guards.js';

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
 * N15: šablony oddílů nového projektu. Názvy oddílů jsou data v jazyce uživatele
 * (jako `DEFAULT_NAMES`), proto žijí v doméně. Kanban rovnou zapne nástěnku (N14)
 * a poslední oddíl nastaví jako oddíl pro dokončené (N16).
 */
export const PROJECT_TEMPLATES = /** @type {const} */ ({
  empty: { view: 'list', sections: ['tasks'], doneSection: null },
  kanban: { view: 'board', sections: ['backlog', 'week', 'done'], doneSection: 'done' },
});

const TEMPLATE_SECTION_NAMES = {
  cs: { tasks: DEFAULT_NAMES.cs.section, backlog: 'Backlog', week: 'Tento týden', done: 'Hotovo' },
  en: { tasks: DEFAULT_NAMES.en.section, backlog: 'Backlog', week: 'This week', done: 'Done' },
};

/**
 * Vstup příkazu `project.create` podle šablony.
 * @param {keyof typeof PROJECT_TEMPLATES} templateId
 * @param {{ id: string, name: string, locale: 'cs' | 'en', newId: () => string }} params
 */
export function projectFromTemplate(templateId, { id, name, locale, newId }) {
  const template = PROJECT_TEMPLATES[templateId];
  const names = TEMPLATE_SECTION_NAMES[locale] ?? TEMPLATE_SECTION_NAMES.cs;
  const sections = template.sections.map((key) => ({ key, id: newId(), name: names[key] }));
  return {
    id,
    name,
    sections: sections.map(({ id: sectionId, name: sectionName }) => ({
      id: sectionId,
      name: sectionName,
    })),
    view: template.view,
    doneSectionId: sections.find((s) => s.key === template.doneSection)?.id ?? null,
  };
}

/**
 * N22: oddíly, které se z projektu přenesou do nového: nearchivované, v pořadí na stránce.
 * @template {{ _id: string, name: string, rank: string, archivedAt?: string | null }} S
 * @param {{ sections?: S[] }} source souhrn projektu (aktivní projekty chodí s oddíly)
 * @returns {S[]}
 */
export function copyableSections(source) {
  return (source.sections ?? []).filter((section) => !section.archivedAt).sort(compareRank);
}

/**
 * N22: vstup příkazu `project.create` podle existujícího projektu. Převezme názvy a pořadí
 * nearchivovaných oddílů, rozvržení a oddíl pro dokončené; všechna ID jsou nová, vazba na oddíl
 * pro dokončené se přemapuje (archivovaný oddíl pro dokončené se nepřenáší). Úkoly se nekopírují.
 * Oddíly se nikdy neořezávají: nad `MAX_NEW_SECTIONS` (a bez oddílu) vyhodí `VALIDATION`.
 * @param {{ view?: 'list' | 'board', doneSectionId?: string | null,
 *   sections?: Array<{ _id: string, name: string, rank: string, archivedAt?: string | null }> }} source
 * @param {{ id: string, name: string, newId: () => string }} params
 */
export function projectFromSource(source, { id, name, newId }) {
  const copied = copyableSections(source);
  if (copied.length === 0 || copied.length > MAX_NEW_SECTIONS) {
    throw new DomainError(
      'VALIDATION',
      `a project can be based on 1–${MAX_NEW_SECTIONS} sections, got ${copied.length}`,
    );
  }
  const sections = copied.map((section) => ({
    sourceId: section._id,
    id: newId(),
    name: section.name,
  }));
  return {
    id,
    name,
    sections: sections.map(({ id: sectionId, name: sectionName }) => ({
      id: sectionId,
      name: sectionName,
    })),
    view: source.view ?? 'list',
    doneSectionId: sections.find((s) => s.sourceId === source.doneSectionId)?.id ?? null,
  };
}

/**
 * UC-01: nový projekt na konci aktivních projektů s oddíly ze šablony (N15; I1: aspoň jeden).
 * N14: rozvržení `view`, N16: volitelný oddíl pro dokončené.
 * Stav musí obsahovat všechny projekty vlastníka (kvůli pořadí).
 */
export function createProject(state, { id, name, sections, view, doneSectionId }, now) {
  const iso = now.toISOString();
  const active = projectsByStatus(state.projects.values(), 'active');
  const changes = new ChangeSet().upsert('projects', {
    _id: id,
    name,
    rank: rankAfter(active, undefined),
    status: 'active',
    archivedAt: null,
    view,
    doneSectionId,
    rev: 0,
    ...stamps(iso),
  });
  let previous = [];
  for (const section of sections) {
    const doc = {
      _id: section.id,
      projectId: id,
      name: section.name,
      rank: rankAfter(previous, undefined),
      collapsed: false,
      archivedAt: null,
      ...stamps(iso),
    };
    changes.upsert('sections', doc);
    previous = [...previous, doc];
  }
  return changes.toJSON();
}

/** N14: seznam nebo nástěnka. Předvolba zobrazení: bez operace a i v archivu (jako sbalení oddílu). */
export function setProjectView(state, { id, view }) {
  const project = getProject(state, id);
  return new ChangeSet().upsert('projects', { ...project, view }).toJSON();
}

/**
 * N16: oddíl pro dokončené. Dokončený úkol nejvyšší úrovně se do něj přesune (`completeTask`),
 * přetažení do něj ho dokončí (`moveTask`). Stav musí obsahovat oddíly projektu.
 */
export function setDoneSection(state, { id, sectionId }, now) {
  assertActive(state, id);
  const project = getProject(state, id);
  if (sectionId !== null) {
    const section = getSection(state, sectionId);
    if (section.projectId !== id) throw new DomainError('NOT_FOUND', `section ${sectionId}`);
    assertSectionActive(state, sectionId);
  }
  return new ChangeSet()
    .upsert('projects', { ...project, doneSectionId: sectionId, updatedAt: now.toISOString() })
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
