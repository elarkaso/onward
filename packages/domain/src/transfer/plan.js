import { generateNKeysBetween } from 'fractional-indexing';
import { DEFAULT_NAMES } from '../commands/projects.js';
import { DomainError } from '../errors.js';
import { compareRank } from '../rank.js';
import { LIMITS } from '../schemas.js';
import { normalizeRepeat, repeatSchema } from '../repeat.js';

/**
 * Import má dva kroky, aby JSON i CSV sdílely jednu cestu do databáze:
 *
 *   soubor ──(planFromJson / planFromCsv)──▶ ImportPlan ──(materializePlan)──▶ Changes
 *
 * ImportPlan je čistý strom bez id a pořadí. Teprve `materializePlan` přidělí nová id
 * (import nikdy nepřepíše existující data) a nové klíče pořadí.
 *
 * @typedef {{ title: string, done: boolean, doneAt?: string | null, priority: string,
 *   due: string | null, note: string, repeat?: import('../repeat.js').Repeat | null,
 *   labels?: string[], createdAt?: string, children: PlanTask[] }} PlanTask `repeat` F2 (už
 *   ověřené, s termínem), `labels` F3 (už normalizované, `cleanLabels`)
 * @typedef {{ name: string, collapsed: boolean, archived?: boolean, done?: boolean,
 *   tasks: PlanTask[] }} PlanSection `archived` = N16 archivovaný oddíl, `done` = oddíl pro dokončené
 * @typedef {{ name: string, status: 'active' | 'archived', archivedAt?: string | null,
 *   createdAt?: string, view?: 'list' | 'board', sections: PlanSection[] }} PlanProject
 * @typedef {{ projects: PlanProject[] }} ImportPlan
 *
 * Upozornění pro uživatele: strojový kód + číslo řádku (CSV). Text skládá frontend.
 * @typedef {{ code: string, line?: number, value?: string }} ImportWarning
 */

/** Horní meze importu (architektura, riziko 5: nad ~5 000 úkolů v projektu se zpomalí příkazy). */
export const IMPORT_LIMITS = {
  projects: 200,
  tasks: 5000,
  sections: 2000,
  // Řádků CSV včetně oddílů a poznámek; kontroluje se před rozborem (ochrana serveru).
  rows: 20_000,
  bytes: 10 * 1024 * 1024,
};

// TS34: proud po záznamech; starý JSON a CSV mají vlastní nezměněné limity.
export const BACKUP_MEDIA_TYPE = 'application/x-ndjson';
export const BACKUP_FORMAT = 'onward-backup';
export const BACKUP_VERSION = 1;

/** Chyba importu: celý soubor je nepoužitelný (`reason` určuje text na FE). */
export const importError = (reason, detail) =>
  new DomainError('IMPORT_INVALID', detail ?? reason, [{ reason }]);

/**
 * Jednořádkový text oříznutý na limit. Vrací `null` pro prázdný text.
 * @param {unknown} value
 * @param {number} max
 * @param {(code: string) => void} warn
 */
export function cleanLine(value, max, warn) {
  const text = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!text) return null;
  if (text.length > max) {
    warn('TEXT_TRUNCATED');
    return text.slice(0, max);
  }
  return text;
}

/** Poznámka: víceřádkový text oříznutý na limit. */
export function cleanNote(value, warn) {
  const text = String(value ?? '').trim();
  if (text.length > LIMITS.note) {
    warn('TEXT_TRUNCATED');
    return text.slice(0, LIMITS.note);
  }
  return text;
}

/**
 * F2: pravidlo opakování z importu. Neplatné pravidlo nebo pravidlo bez termínu (I11) se vynechá
 * s upozorněním `REPEAT_IGNORED`; úkol se naimportuje bez opakování.
 * @param {unknown} value
 * @param {string | null} due
 * @param {(code: string) => void} warn
 * @returns {import('../repeat.js').Repeat | null}
 */
export function cleanRepeat(value, due, warn) {
  if (value === null || value === undefined) return null;
  const parsed = repeatSchema.safeParse(value);
  if (!parsed.success || !due) {
    warn('REPEAT_IGNORED');
    return null;
  }
  return normalizeRepeat(parsed.data, due);
}

/** Počty pro náhled a hlášení: „2 projekty, 5 oddílů, 48 úkolů“. */
export function summarizePlan(plan) {
  let sections = 0;
  let tasks = 0;
  const count = (list) => {
    for (const task of list) {
      tasks += 1;
      count(task.children);
    }
  };
  for (const project of plan.projects) {
    sections += project.sections.length;
    for (const section of project.sections) count(section.tasks);
  }
  return { projects: plan.projects.length, sections, tasks };
}

/** Ověří meze plánu. */
export function assertWithinLimits(plan) {
  const { projects, tasks } = summarizePlan(plan);
  if (projects === 0) throw importError('EMPTY');
  if (projects > IMPORT_LIMITS.projects || tasks > IMPORT_LIMITS.tasks) {
    throw importError('TOO_LARGE', `${projects} projects, ${tasks} tasks`);
  }
}

/** `n` klíčů pořadí za sebou (mezi `after` a koncem). */
const ranks = (n, after = null) => (n === 0 ? [] : generateNKeysBetween(after, null, n));

/**
 * Plán → nové dokumenty. Čistá funkce: id dodá `newId` (server: `crypto.randomUUID`).
 *
 * Vynucuje invarianty: projekt bez aktivního oddílu dostane „Úkoly“ (I1) a hotový úkol
 * dokončí i své otevřené potomky (I4, stejně jako `completeTask`).
 *
 * @param {ImportPlan} plan
 * @param {{ existingProjects: Iterable<{rank: string, _id: string}>, newId: () => string, now: Date,
 *   names?: typeof DEFAULT_NAMES.cs }} ctx `names` = výchozí názvy v jazyce uživatele
 * @returns {{ changes: import('../state.js').Changes, projectIds: string[], warnings: ImportWarning[] }}
 */
export function materializePlan(plan, { existingProjects, newId, now, names = DEFAULT_NAMES.cs }) {
  assertWithinLimits(plan);
  const iso = now.toISOString();
  const warnings = [];
  const projects = [];
  const sections = [];
  const tasks = [];

  const last = [...existingProjects].sort(compareRank).at(-1)?.rank ?? null;
  const projectRanks = ranks(plan.projects.length, last);

  plan.projects.forEach((planProject, p) => {
    const projectId = newId();
    const project = {
      _id: projectId,
      name: planProject.name,
      rank: projectRanks[p],
      status: planProject.status,
      archivedAt: planProject.status === 'archived' ? (planProject.archivedAt ?? iso) : null,
      view: planProject.view ?? 'list',
      doneSectionId: null,
      rev: 0,
      createdAt: planProject.createdAt ?? iso,
      updatedAt: iso,
    };
    projects.push(project);

    const planSections = planProject.sections.some((section) => !section.archived)
      ? planProject.sections
      : [...planProject.sections, { name: names.section, collapsed: false, tasks: [] }];
    const sectionRanks = ranks(planSections.length);

    planSections.forEach((planSection, s) => {
      const sectionId = newId();
      sections.push({
        _id: sectionId,
        projectId,
        name: planSection.name,
        rank: sectionRanks[s],
        collapsed: planSection.collapsed,
        archivedAt: planSection.archived ? iso : null,
        createdAt: iso,
        updatedAt: iso,
      });
      if (planSection.done && !planSection.archived && !project.doneSectionId) {
        project.doneSectionId = sectionId;
      }

      /** @param {PlanTask[]} list @param {string | null} parentId @param {string | null} doneParentAt */
      const addTasks = (list, parentId, doneParentAt) => {
        const taskRanks = ranks(list.length);
        list.forEach((planTask, t) => {
          let { done } = planTask;
          let doneAt = done ? (planTask.doneAt ?? iso) : null;
          if (doneParentAt && !done) {
            done = true;
            doneAt = doneParentAt;
            warnings.push({ code: 'DONE_CASCADED', value: planTask.title });
          }
          const taskId = newId();
          tasks.push({
            _id: taskId,
            projectId,
            sectionId,
            parentId,
            rank: taskRanks[t],
            title: planTask.title,
            done,
            doneAt,
            priority: planTask.priority,
            due: planTask.due,
            note: planTask.note,
            ...(planTask.repeat ? { repeat: planTask.repeat } : {}),
            ...(planTask.labels?.length ? { labels: planTask.labels } : {}),
            createdAt: planTask.createdAt ?? iso,
            updatedAt: iso,
          });
          addTasks(planTask.children, taskId, done ? doneAt : null);
        });
      };
      addTasks(planSection.tasks, null, null);
    });
  });

  const changes = {
    projects: { upsert: projects, remove: [] },
    sections: { upsert: sections, remove: [] },
  };
  if (tasks.length) changes.tasks = { upsert: tasks, remove: [] };
  return {
    changes,
    projectIds: projects.map((p) => p._id),
    warnings,
  };
}
