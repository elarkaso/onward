import { createState } from '@onward/domain';
import { fromDb } from './mapping.js';

/**
 * Co se má načíst pro příkaz.
 * @typedef {{ projectIds?: string[], allProjects?: boolean, content?: boolean }} Scope
 * - `projectIds`: projekty včetně oddílů a úkolů (pokud `content !== false`)
 * - `allProjects`: všechny projekty vlastníka bez obsahu (pořadí v navigaci)
 */

/**
 * Načte stav projektů vlastníka. Každý dotaz filtruje `ownerId` (I8), takže
 * cizí data se do stavu nikdy nedostanou a příkaz skončí NOT_FOUND.
 * @param {import('mongodb').Db} db
 * @param {string} ownerId
 * @param {Scope} scope
 * @param {import('mongodb').ClientSession} [session]
 */
export async function loadProjectState(db, ownerId, scope, session) {
  const ids = scope.projectIds ?? [];
  const projectFilter = scope.allProjects ? { ownerId } : { ownerId, _id: { $in: ids } };
  const loadContent = ids.length > 0 && scope.content !== false;
  const byProject = { ownerId, projectId: { $in: ids } };

  // Dotazy jdou po sobě: v jedné transakci (session) MongoDB nepovoluje souběžné operace.
  const projects = await db.collection('projects').find(projectFilter, { session }).toArray();
  const sections = loadContent
    ? await db.collection('sections').find(byProject, { session }).toArray()
    : [];
  const tasks = loadContent
    ? await db.collection('tasks').find(byProject, { session }).toArray()
    : [];
  return createState({
    projects: projects.map(fromDb),
    sections: sections.map(fromDb),
    tasks: tasks.map(fromDb),
  });
}

/**
 * Najde projekt, do kterého patří dokument (oddíl nebo úkol) vlastníka.
 * @returns {Promise<string | null>}
 */
export async function projectIdOf(db, collection, ownerId, id, session) {
  const doc = await db
    .collection(collection)
    .findOne({ _id: id, ownerId }, { session, projection: { projectId: 1 } });
  return doc?.projectId ?? null;
}
