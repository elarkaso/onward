import { doneSectionOf } from './guards.js';
import { reopenTargetSection } from './tasks.js';
import { describeDeleted, restorePlaces } from './trash.js';

/**
 * TS14: co příkaz čte ze stavu dotčených projektů. Server podle toho načte jen potřebnou část
 * projektu místo všech oddílů a úkolů (`loadCommandState` v apps/api). Výsledek příkazu nad
 * takovým stavem musí být stejný jako nad celým projektem; hlídá to `test/reads.test.js`
 * pro všechny příkazy (porovnání s celým stavem).
 *
 * Projekty vybírá server sám (`resolveScope`: jeden projekt, zdroj a cíl přesunu, všechny).
 *
 * @typedef {{ sectionId: string, parentId: string | null }} Group skupina sourozenců
 * @typedef {{
 *   ids?: Array<string | null>,
 *   subtrees?: Array<string | null>,
 *   labels?: string[],
 *   paths?: Array<string | null>,
 *   sections?: string[],
 *   groups?: (state: import('../state.js').ProjectState) => Group[],
 * }} TaskReads
 * - `ids`: jednotlivé úkoly
 * - `subtrees`: úkol a všichni jeho potomci (I2: leží ve stejném oddílu)
 * - `paths`: úkol a všichni jeho předci (I3: ve stejném oddílu)
 * - `sections`: všechny úkoly oddílu
 * - `labels`: F3, všechny úkoly se štítkem (projekty s nimi vybere server, `scope.label`)
 * - `groups`: sourozenci, jen kvůli pořadí (`rank`). Načtou se jen pole `SIBLING_FIELDS`
 *   a příkaz je nesmí měnit ani mazat (server to ověří). Funkce dostane stav s projekty,
 *   oddíly a úkoly z `ids`, kořeny `subtrees` a `paths` (bez potomků a předků).
 * `null` v seznamech se ignoruje (např. `parentId` úkolu nejvyšší úrovně).
 *
 * @typedef {{ sections?: boolean, tasks?: 'all' | TaskReads }} Reads
 * - `sections`: všechny oddíly dotčených projektů (je jich málo, `sectionsOf`, I1, N16)
 * - `tasks`: `'all'` = všechny úkoly dotčených projektů, jinak jen vyjmenované
 */

/** Pole sourozence ze skupiny `groups` (víc příkazy nečtou: `siblingsOf` a `rankAfter`). */
export const SIBLING_FIELDS = /** @type {const} */ ([
  '_id',
  'projectId',
  'sectionId',
  'parentId',
  'rank',
]);

/** @type {() => Reads} */
const projectsOnly = () => ({});
/** @type {() => Reads} */
const withSections = () => ({ sections: true });

/** Úkol nejvyšší úrovně do oddílu pro dokončené: první sourozenec tam určí pořadí (N16). */
function completeGroups(state, id) {
  const task = state.tasks.get(id);
  if (!task || task.parentId !== null) return [];
  const doneSectionId = doneSectionOf(state, task.projectId);
  return doneSectionId && doneSectionId !== task.sectionId
    ? [{ sectionId: doneSectionId, parentId: null }]
    : [];
}

/** Znovu otevřený úkol z oddílu pro dokončené se vrací na začátek jiného oddílu (N16). */
function reopenGroups(state, id) {
  const task = state.tasks.get(id);
  if (!task?.done || task.parentId !== null) return [];
  const doneSectionId = doneSectionOf(state, task.projectId);
  if (task.sectionId !== doneSectionId) return [];
  const target = reopenTargetSection(state, task, doneSectionId);
  return target ? [{ sectionId: target, parentId: null }] : [];
}

/** Obnovení z koše: existence všech položek, u úkolu místo návratu a jeho předci (I4). */
function restoreReads({ deleted }) {
  const ids = deleted.tasks.map((task) => task._id);
  const { kind, projectId } = describeDeleted(deleted);
  if ((kind !== 'task' && kind !== 'tasks') || ids.length === 0) {
    return { sections: true, tasks: { ids } };
  }
  const named = new Set(ids);
  const roots = deleted.tasks.filter((task) => !named.has(task.parentId));
  return {
    sections: true,
    tasks: {
      ids,
      paths: roots.map((root) => root.parentId),
      groups: (state) => {
        if (!state.projects.has(projectId)) return [];
        return restorePlaces(state, deleted)
          .filter(({ sectionId }) => sectionId)
          .map(({ sectionId, parentId }) => ({ sectionId, parentId }));
      },
    },
  };
}

/** @type {Record<string, (input: any) => Reads>} */
const READS = {
  'project.create': projectsOnly,
  'project.rename': projectsOnly,
  'project.view': projectsOnly,
  'project.doneSection': withSections,
  'project.move': projectsOnly,
  'project.archive': projectsOnly,
  'project.restore': projectsOnly,
  'project.delete': () => ({ sections: true, tasks: 'all' }),
  'section.create': withSections,
  'section.rename': withSections,
  'section.move': withSections,
  'section.delete': ({ id }) => ({ sections: true, tasks: { sections: [id] } }),
  'section.collapse': withSections,
  'section.archive': withSections,
  'section.restore': withSections,
  'task.create': ({ id, sectionId, parentId }) => ({
    sections: true,
    // `id`: opakovaný požadavek se stejným id vrátí existující úkol (idempotence, run-command.js).
    tasks: { ids: [id], paths: [parentId], groups: () => [{ sectionId, parentId }] },
  }),
  'task.update': ({ id }) => ({ sections: true, tasks: { ids: [id] } }),
  'task.complete': ({ id }) => ({
    sections: true,
    tasks: { subtrees: [id], groups: (state) => completeGroups(state, id) },
  }),
  'task.reopen': ({ id }) => ({
    sections: true,
    tasks: { subtrees: [id], paths: [id], groups: (state) => reopenGroups(state, id) },
  }),
  'task.move': ({ id, sectionId, parentId }) => ({
    sections: true,
    tasks: { subtrees: [id], paths: [parentId], groups: () => [{ sectionId, parentId }] },
  }),
  'task.delete': ({ id }) => ({ sections: true, tasks: { subtrees: [id] } }),
  // F3: úkoly se štítkem ze všech projektů (oddíly ani sourozence příkaz nečte).
  'label.rename': ({ name }) => ({ tasks: { labels: [name] } }),
  'label.delete': ({ name }) => ({ tasks: { labels: [name] } }),
  // N29: originál s podstromem, předci (I4), id kopií (nesmí existovat) a sourozenci originálu (pořadí).
  'task.duplicate': ({ id, ids }) => ({
    sections: true,
    tasks: {
      ids: Object.values(ids ?? {}),
      subtrees: [id],
      paths: [id],
      groups: (state) => {
        const task = state.tasks.get(id);
        return task ? [{ sectionId: task.sectionId, parentId: task.parentId }] : [];
      },
    },
  }),
  'trash.restore': restoreReads,
  // F4: hromadné akce čtou totéž co jejich příkaz pro jeden úkol, pro každý vybraný úkol.
  'task.completeMany': ({ ids }) => ({
    sections: true,
    tasks: { subtrees: ids, groups: (state) => ids.flatMap((id) => completeGroups(state, id)) },
  }),
  'task.updateMany': ({ ids }) => ({ sections: true, tasks: { ids } }),
  'task.moveMany': ({ ids, sectionId }) => ({
    sections: true,
    tasks: { subtrees: ids, groups: () => [{ sectionId, parentId: null }] },
  }),
  'task.deleteMany': ({ ids }) => ({ sections: true, tasks: { subtrees: ids } }),
};

/**
 * Co příkaz čte (TS14).
 * @param {string} type typ příkazu z `COMMANDS`
 * @param {any} input vstup po `parseInput`
 * @returns {Reads}
 */
export function commandReads(type, input) {
  const reads = READS[type];
  if (!reads) throw new Error(`Unknown command ${type}`);
  return reads(input);
}
