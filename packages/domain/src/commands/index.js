import { DomainError } from '../errors.js';
import { inputSchemas } from '../schemas.js';
import {
  archiveProject,
  createProject,
  deleteProject,
  moveProject,
  renameProject,
  restoreProject,
  setDoneSection,
  setProjectView,
} from './projects.js';
import {
  archiveSection,
  createSection,
  deleteSection,
  moveSection,
  renameSection,
  restoreSection,
  setSectionCollapsed,
} from './sections.js';
import {
  completeTask,
  createTask,
  deleteTask,
  duplicateTask,
  moveTask,
  reopenTask,
  updateTask,
} from './tasks.js';
import { completeTasks, deleteTasks, moveTasks, updateTasks } from './bulk.js';
import { deleteLabel, renameLabel } from './labels.js';
import { restoreDeleted } from './trash.js';

/**
 * Registr příkazů. Klíč je typ operace (ukládá se do `ops.type`).
 * `recordsOp: false` = předvolba, která nevytváří operaci pro „Zpět“.
 */
export const COMMANDS = {
  'project.create': { run: createProject, recordsOp: true },
  'project.rename': { run: renameProject, recordsOp: true },
  'project.view': { run: setProjectView, recordsOp: false },
  'project.doneSection': { run: setDoneSection, recordsOp: true },
  'project.move': { run: moveProject, recordsOp: true },
  'project.archive': { run: archiveProject, recordsOp: true },
  'project.restore': { run: restoreProject, recordsOp: true },
  'project.delete': { run: deleteProject, recordsOp: true },
  'section.create': { run: createSection, recordsOp: true },
  'section.rename': { run: renameSection, recordsOp: true },
  'section.move': { run: moveSection, recordsOp: true },
  'section.delete': { run: deleteSection, recordsOp: true },
  'section.collapse': { run: setSectionCollapsed, recordsOp: false },
  'section.archive': { run: archiveSection, recordsOp: true },
  'section.restore': { run: restoreSection, recordsOp: true },
  'task.create': { run: createTask, recordsOp: true },
  'task.update': { run: updateTask, recordsOp: true },
  'task.complete': { run: completeTask, recordsOp: true },
  'task.reopen': { run: reopenTask, recordsOp: true },
  'task.move': { run: moveTask, recordsOp: true },
  'task.delete': { run: deleteTask, recordsOp: true },
  'task.duplicate': { run: duplicateTask, recordsOp: true },
  'task.completeMany': { run: completeTasks, recordsOp: true },
  'task.updateMany': { run: updateTasks, recordsOp: true },
  'task.moveMany': { run: moveTasks, recordsOp: true },
  'task.deleteMany': { run: deleteTasks, recordsOp: true },
  'label.rename': { run: renameLabel, recordsOp: true },
  'label.delete': { run: deleteLabel, recordsOp: true },
  'trash.restore': { run: restoreDeleted, recordsOp: true },
};

/**
 * Ověří vstup schématem (I6 a tvar dat) a vrátí očištěná data.
 * @param {keyof typeof COMMANDS} type
 * @param {unknown} input
 */
export function parseInput(type, input) {
  const result = inputSchemas[type].safeParse(input);
  if (!result.success) {
    throw new DomainError('VALIDATION', result.error.message, result.error.issues);
  }
  return result.data;
}

/**
 * Jediný vstupní bod pro klienta i server: validace → čistá funkce příkazu.
 * @param {keyof typeof COMMANDS} type
 * @param {import('../state.js').ProjectState} state
 * @param {unknown} rawInput
 * @param {Date} now
 * @returns {{ input: any, changes: import('../state.js').Changes }}
 */
export function executeCommand(type, state, rawInput, now) {
  const command = COMMANDS[type];
  if (!command) throw new Error(`Unknown command ${type}`);
  const input = parseInput(type, rawInput);
  return { input, changes: command.run(state, input, now) };
}
