import { z } from 'zod';
import { DEFAULT_NAMES } from '../commands/projects.js';
import { compareRank } from '../rank.js';
import { cleanLabels } from '../labels.js';
import { LIMITS, PRIORITIES, PROJECT_VIEWS } from '../schemas.js';
import { IMPORT_LIMITS, cleanLine, cleanNote, cleanRepeat, importError } from './plan.js';

/** Identifikace formátu zálohy. Verze se zvýší, až se tvar souboru změní nezpětně. */
export const EXPORT_FORMAT = 'onward-export';
export const EXPORT_VERSION = 1;

/**
 * Záloha všech dat vlastníka (JSON). Dokumenty jsou v doménovém tvaru,
 * takže soubor je čitelný i pro člověka a jiné nástroje.
 * @param {{ projects: any[], sections: any[], tasks: any[] }} docs
 * @param {Date} now
 */
export function buildExport({ projects, sections, tasks }, now) {
  const sorted = (list) => [...list].sort(compareRank);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    projects: sorted(projects),
    sections: sorted(sections),
    tasks: sorted(tasks),
  };
}

// Schéma je benevolentní k chybějícím volitelným polím (ruční úpravy souboru),
// ale přísné na vazby mezi dokumenty.
const iso = z.iso.datetime({ offset: true }).nullable().optional();
const exportSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  projects: z.unknown(),
  sections: z.unknown(),
  tasks: z.unknown(),
});
const projectSchema = z.object({
  _id: z.string().min(1),
  name: z.string(),
  rank: z.string().optional(),
  status: z.enum(['active', 'archived']).default('active'),
  archivedAt: iso,
  createdAt: iso,
  // N14, N16 (zálohy ze starších verzí je nemají)
  view: z.enum(PROJECT_VIEWS).default('list'),
  doneSectionId: z.string().nullable().default(null),
});
const sectionSchema = z.object({
  _id: z.string().min(1),
  projectId: z.string(),
  name: z.string(),
  rank: z.string().optional(),
  collapsed: z.boolean().default(false),
  archivedAt: iso,
});
const taskSchema = z.object({
  _id: z.string().min(1),
  sectionId: z.string(),
  parentId: z.string().nullable().default(null),
  rank: z.string().optional(),
  title: z.string(),
  done: z.boolean().default(false),
  doneAt: iso,
  priority: z.enum(PRIORITIES).default('none'),
  due: z.iso.date().nullable().default(null),
  note: z.string().default(''),
  // F2: ověří `cleanRepeat` (neplatné pravidlo jen upozornění, úkol se naimportuje).
  repeat: z.unknown().optional(),
  // F3: ověří `cleanLabels` (neplatný štítek jen upozornění).
  labels: z.unknown().optional(),
  createdAt: iso,
});

/**
 * @template T
 * @param {unknown[]} rows
 * @param {z.ZodType<T>} schema
 * @param {string} collection
 */
function parseRows(rows, schema, collection) {
  return Array.from(rows, (row, index) => {
    const parsed = schema.safeParse(row);
    if (!parsed.success) throw importError('INVALID_JSON', `Invalid ${collection}[${index}]`);
    return parsed.data;
  });
}

/** Řazení podle pořadí; dokumenty bez `rank` zůstanou v pořadí ze souboru. */
const byRank = (list) =>
  list
    .map((doc, index) => ({ doc, index }))
    .sort((a, b) =>
      a.doc.rank && b.doc.rank ? compareRank(a.doc, b.doc) || a.index - b.index : a.index - b.index,
    )
    .map(({ doc }) => doc);

/**
 * Záloha (JSON) → ImportPlan. Ověří tvar i vazby: oddíl patří existujícímu
 * projektu, úkol existujícímu oddílu, rodič leží ve stejném oddílu a strom nemá cykly.
 * @param {unknown} data
 * @param {{ names?: typeof DEFAULT_NAMES.cs }} [options] výchozí názvy v jazyce uživatele
 * @returns {{ plan: import('./plan.js').ImportPlan, warnings: import('./plan.js').ImportWarning[] }}
 */
export function planFromJson(data, { names = DEFAULT_NAMES.cs } = {}) {
  const parsed = exportSchema.safeParse(data);
  if (!parsed.success) {
    const formatIssue = parsed.error.issues.some((i) => i.path[0] === 'format');
    throw importError(formatIssue ? 'NOT_ONWARD_EXPORT' : 'INVALID_JSON');
  }
  const { projects: rawProjects, sections: rawSections, tasks: rawTasks } = parsed.data;
  if (!Array.isArray(rawProjects) || !Array.isArray(rawSections) || !Array.isArray(rawTasks)) {
    throw importError('INVALID_JSON');
  }
  // Než začneme validovat první řádek, ověřit délky všech tří kolekcí.
  if (
    rawProjects.length > IMPORT_LIMITS.projects ||
    rawSections.length > IMPORT_LIMITS.sections ||
    rawTasks.length > IMPORT_LIMITS.tasks
  ) {
    throw importError('TOO_LARGE');
  }
  const projects = parseRows(rawProjects, projectSchema, 'projects');
  const sections = parseRows(rawSections, sectionSchema, 'sections');
  const tasks = parseRows(rawTasks, taskSchema, 'tasks');
  const warnings = [];
  const warn = (value) => (code) => warnings.push({ code, value });

  const ids = new Set();
  for (const doc of [...projects, ...sections, ...tasks]) {
    if (ids.has(doc._id)) throw importError('BROKEN_REFERENCE', `duplicate id ${doc._id}`);
    ids.add(doc._id);
  }

  const projectIds = new Set(projects.map((p) => p._id));
  const sectionsByProject = new Map();
  for (const section of sections) {
    if (!sectionsByProject.has(section.projectId)) sectionsByProject.set(section.projectId, []);
    sectionsByProject.get(section.projectId).push(section);
  }
  const sectionById = new Map(sections.map((s) => [s._id, s]));
  const taskById = new Map(tasks.map((t) => [t._id, t]));
  for (const section of sections) {
    if (!projectIds.has(section.projectId)) throw importError('BROKEN_REFERENCE', section._id);
  }

  const children = new Map();
  for (const task of byRank(tasks)) {
    if (!sectionById.has(task.sectionId)) throw importError('BROKEN_REFERENCE', task._id);
    if (task.parentId !== null) {
      const parent = taskById.get(task.parentId);
      if (!parent || parent.sectionId !== task.sectionId) {
        throw importError('BROKEN_REFERENCE', task._id);
      }
    }
    const key = task.parentId ?? `section:${task.sectionId}`;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(task);
  }

  let reached = 0;
  const toPlanTasks = (key) =>
    (children.get(key) ?? []).map((task) => {
      reached += 1;
      let title = cleanLine(task.title, LIMITS.title, warn(task.title));
      if (!title) {
        // Bez názvu úkol neprojde (I6), ale zahodit ho by smazalo i jeho pod-úkoly.
        warnings.push({ code: 'TITLE_EMPTY_RENAMED' });
        title = names.untitled;
      }
      return {
        title,
        done: task.done,
        doneAt: task.doneAt ?? null,
        priority: task.priority,
        due: task.due,
        note: cleanNote(task.note, warn(title)),
        repeat: cleanRepeat(task.repeat, task.due, warn(title)),
        labels: cleanLabels(task.labels, warn(title)),
        createdAt: task.createdAt ?? undefined,
        children: toPlanTasks(task._id),
      };
    });

  const plan = {
    projects: byRank(projects).map((project) => ({
      name: cleanLine(project.name, LIMITS.name, warn(project.name)) ?? names.untitled,
      status: project.status,
      archivedAt: project.archivedAt ?? null,
      createdAt: project.createdAt ?? undefined,
      view: project.view,
      sections: byRank(sectionsByProject.get(project._id) ?? []).map((section) => ({
        name: cleanLine(section.name, LIMITS.name, warn(section.name)) ?? names.untitled,
        collapsed: section.collapsed,
        archived: Boolean(section.archivedAt),
        done: section._id === project.doneSectionId,
        tasks: toPlanTasks(`section:${section._id}`),
      })),
    })),
  };
  // Úkol, ke kterému se od oddílu nedá dojít, je součástí cyklu (a → b → a).
  if (reached !== tasks.length) throw importError('BROKEN_REFERENCE', 'cycle');
  return { plan, warnings };
}
