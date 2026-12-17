/**
 * Mapování typů příkazů (klíče `COMMANDS`) na HTTP požadavky podle kontraktu API. Vstup je
 * očištěný vstup příkazu; `id` z cesty se do těla neposílá.
 *
 * TS18: tabulku používá klient (`useCommand.js`) a test `apps/api/test/contract.test.js` pro
 * každý příkaz ověří, že trasa na serveru existuje a dá stejný výsledek jako příkaz v doméně.
 * Chybí jen příkazy, které klient neposílá (`SERVER_ONLY_COMMANDS`).
 * @type {Record<string, (input: any) => [method: string, path: string, body?: unknown]>}
 */
export const COMMAND_HTTP = {
  // Celý vstup: N15 `sections`, `view`, `doneSectionId`. Změna z fronty uložená klientem před N15
  // má `sectionId` / `sectionName`; server ji převede stejně jako schéma v doméně.
  'project.create': (i) => ['POST', '/api/projects', i],
  'project.rename': (i) => ['PATCH', `/api/projects/${i.id}`, { name: i.name }],
  'project.view': (i) => ['PATCH', `/api/projects/${i.id}`, { view: i.view }],
  'project.doneSection': (i) => [
    'PUT',
    `/api/projects/${i.id}/done-section`,
    { sectionId: i.sectionId },
  ],
  'project.move': (i) => ['POST', `/api/projects/${i.id}/move`, afterBody(i)],
  'project.archive': (i) => ['POST', `/api/projects/${i.id}/archive`],
  'project.restore': (i) => ['POST', `/api/projects/${i.id}/restore`],
  'project.delete': (i) => ['DELETE', `/api/projects/${i.id}`],
  'section.create': (i) => [
    'POST',
    `/api/projects/${i.projectId}/sections`,
    { id: i.id, name: i.name, ...afterBody(i) },
  ],
  'section.rename': (i) => ['PATCH', `/api/sections/${i.id}`, { name: i.name }],
  'section.collapse': (i) => ['PATCH', `/api/sections/${i.id}`, { collapsed: i.collapsed }],
  'section.move': (i) => ['POST', `/api/sections/${i.id}/move`, afterBody(i)],
  'section.delete': (i) => ['DELETE', `/api/sections/${i.id}`],
  'section.archive': (i) => ['POST', `/api/sections/${i.id}/archive`],
  'section.restore': (i) => ['POST', `/api/sections/${i.id}/restore`],
  'task.create': (i) => [
    'POST',
    '/api/tasks',
    {
      id: i.id,
      sectionId: i.sectionId,
      parentId: i.parentId,
      ...afterBody(i),
      title: i.title,
      priority: i.priority,
      due: i.due,
      note: i.note,
      repeat: i.repeat,
      labels: i.labels,
    },
  ],
  'task.update': ({ id, ...fields }) => ['PATCH', `/api/tasks/${id}`, fields],
  'task.complete': (i) => ['POST', `/api/tasks/${i.id}/complete`, todayBody(i)],
  'task.reopen': (i) => ['POST', `/api/tasks/${i.id}/reopen`],
  'task.move': (i) => [
    'POST',
    `/api/tasks/${i.id}/move`,
    { sectionId: i.sectionId, parentId: i.parentId, ...afterBody(i), ...todayBody(i) },
  ],
  'task.delete': (i) => ['DELETE', `/api/tasks/${i.id}`],
  'task.duplicate': (i) => ['POST', `/api/tasks/${i.id}/duplicate`, { ids: i.ids }],
  // F4: hromadné akce; celý vstup v těle (seznam `ids`).
  'task.completeMany': (i) => ['POST', '/api/tasks/bulk/complete', { ids: i.ids, ...todayBody(i) }],
  'task.updateMany': (i) => ['POST', '/api/tasks/bulk/update', i],
  'task.moveMany': (i) => [
    'POST',
    '/api/tasks/bulk/move',
    { ids: i.ids, sectionId: i.sectionId, ...todayBody(i) },
  ],
  'task.deleteMany': (i) => ['POST', '/api/tasks/bulk/delete', { ids: i.ids }],
  // F3: štítek v cestě (Unicode, `encodeURIComponent`).
  'label.rename': (i) => [
    'PATCH',
    `/api/labels/${encodeURIComponent(i.name)}`,
    { newName: i.newName },
  ],
  'label.delete': (i) => ['DELETE', `/api/labels/${encodeURIComponent(i.name)}`],
};

/** F2: místní dnešek zařízení (opakované úkoly); chybí u změn uložených starším klientem. */
function todayBody(input) {
  return input.today === undefined ? {} : { today: input.today };
}

/** `afterId`: chybí = na konec, `null` = na začátek, id = za sourozence. */
function afterBody(input) {
  return input.afterId === undefined ? {} : { afterId: input.afterId };
}

/** Příkazy bez vlastní trasy: obnovení z koše skládá server z před-obrazu (`POST /api/trash/:opId/restore`). */
export const SERVER_ONLY_COMMANDS = /** @type {const} */ (['trash.restore']);
