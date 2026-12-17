import {
  COMMANDS,
  COMMAND_HTTP,
  SERVER_ONLY_COMMANDS,
  applyChanges,
  createState,
  executeCommand,
  parseInput,
} from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { useApp, uuid } from './helpers.js';

/**
 * TS18: kontrakt API je jen jeden. Klient posílá příkazy podle `COMMAND_HTTP` (@onward/domain);
 * tady každý požadavek z tabulky projde skutečnými trasami API a stav na serveru se porovná se
 * stavem, který z téhož příkazu spočítá doména (optimistická změna na klientu).
 */
const ctx = useApp();

/** Časy a revize nastavuje server sám; porovná se jen, zda čas je nastavený. */
const TIMES = ['createdAt', 'updatedAt', 'doneAt', 'archivedAt'];

function normalize(state) {
  const docs = (map) =>
    [...map.values()]
      .map(({ rev: _rev, ...doc }) => {
        for (const field of TIMES) if (field in doc) doc[field] = doc[field] ? 'set' : null;
        return doc;
      })
      .sort((a, b) => (a._id < b._id ? -1 : 1));
  return {
    projects: docs(state.projects),
    sections: docs(state.sections),
    tasks: docs(state.tasks),
  };
}

/** Všechna data uživatele tak, jak je vrací API (aktivní i archivované projekty). */
async function serverState(client) {
  const docs = { projects: [], sections: [], tasks: [] };
  for (const status of ['active', 'archived']) {
    const { projects } = (await client.get(`/api/projects?status=${status}`)).data;
    for (const { _id } of projects) {
      const res = await client.get(`/api/projects/${_id}`);
      expect(res.statusCode, `GET /api/projects/${_id} → ${res.body}`).toBe(200);
      const { data } = res;
      docs.projects.push(data.project);
      docs.sections.push(...data.sections);
      docs.tasks.push(...data.tasks);
    }
  }
  return createState(docs);
}

describe('kontrakt API (TS18)', () => {
  it('každý příkaz kromě serverových má požadavek v COMMAND_HTTP', () => {
    expect(Object.keys(COMMAND_HTTP).sort()).toEqual(
      Object.keys(COMMANDS)
        .filter((type) => !(/** @type {readonly string[]} */ (SERVER_ONLY_COMMANDS).includes(type)))
        .sort(),
    );
  });

  it('požadavek z COMMAND_HTTP změní data na serveru stejně jako příkaz v doméně', async () => {
    const client = await ctx.signUp();
    /** @type {Record<string, string>} Id podle jména, při prvním použití nové */
    const id = new Proxy({}, { get: (ids, name) => (ids[name] ??= uuid()) });
    /** @type {Array<[keyof typeof COMMANDS, Record<string, unknown>]>} */
    const steps = [
      [
        'project.create',
        {
          id: id.P,
          name: 'Byt',
          sections: [
            { id: id.S1, name: 'Úkoly' },
            { id: id.S2, name: 'Backlog' },
          ],
          view: 'list',
          doneSectionId: null,
        },
      ],
      ['project.create', { id: id.Q, name: 'Chata', sections: [{ id: id.Q1, name: 'Úkoly' }] }],
      ['section.create', { id: id.S3, projectId: id.P, name: 'Hotovo' }],
      ['section.create', { id: id.S0, projectId: id.P, name: 'Nahoře', afterId: null }],
      ['section.rename', { id: id.S2, name: 'Později' }],
      ['section.move', { id: id.S2, afterId: null }],
      ['section.collapse', { id: id.S2, collapsed: true }],
      ['project.doneSection', { id: id.P, sectionId: id.S3 }],
      [
        'task.create',
        {
          id: id.T1,
          sectionId: id.S1,
          title: 'Dlažba',
          priority: 'high',
          due: '2026-12-24',
          note: 'Rozměry',
          labels: ['Práce', 'doma'],
        },
      ],
      ['task.create', { id: id.T2, sectionId: id.S1, parentId: id.T1, title: 'Změřit' }],
      ['task.create', { id: id.T3, sectionId: id.S1, title: 'Na začátek', afterId: null }],
      [
        'task.update',
        { id: id.T1, title: 'Dlažba v koupelně', priority: 'low', due: null, note: '' },
      ],
      ['task.update', { id: id.T2, due: '2026-12-20' }],
      ['task.move', { id: id.T3, sectionId: id.S2, parentId: null }],
      ['task.move', { id: id.T3, sectionId: id.S1, parentId: id.T1, afterId: null }],
      ['task.complete', { id: id.T1 }],
      ['task.reopen', { id: id.T2 }],
      // N29: T3 (pod T1) v `ids` chybí, nezkopíruje se.
      ['task.duplicate', { id: id.T1, ids: { [id.T1]: id.D1, [id.T2]: id.D2 } }],
      ['task.move', { id: id.T1, sectionId: id.Q1, parentId: null, afterId: null }],
      ['task.delete', { id: id.T3 }],
      ['section.archive', { id: id.S2 }],
      ['section.restore', { id: id.S2 }],
      ['section.delete', { id: id.S2 }],
      ['project.rename', { id: id.P, name: 'Byt 2+1' }],
      ['project.view', { id: id.P, view: 'board' }],
      ['project.move', { id: id.Q, afterId: null }],
      ['project.archive', { id: id.Q }],
      ['project.restore', { id: id.Q }],
      ['project.delete', { id: id.Q }],
      // F3: kopie D1 nese štítky T1 (T1 zmizel s projektem Q).
      ['label.rename', { name: 'práce', newName: 'Doma' }],
      ['label.delete', { name: 'doma' }],
    ];

    await expectSameAsDomain(client, steps);
  });

  // Samostatný účet: limit čtení projektu (TS47) platí na uživatele.
  it('F2: opakovaný úkol (pravidlo, výskyt s místním dneškem, přesun do oddílu pro dokončené)', async () => {
    const client = await ctx.signUp();
    /** @type {Record<string, string>} */
    const id = new Proxy({}, { get: (ids, name) => (ids[name] ??= uuid()) });
    await expectSameAsDomain(client, [
      [
        'project.create',
        {
          id: id.P,
          name: 'Zahrada',
          sections: [
            { id: id.S1, name: 'Úkoly' },
            { id: id.S2, name: 'Hotovo' },
          ],
          doneSectionId: id.S2,
        },
      ],
      [
        'task.create',
        {
          id: id.R,
          sectionId: id.S1,
          title: 'Zalít',
          due: '2026-12-04',
          repeat: { unit: 'week', weekdays: [1, 5] },
        },
      ],
      ['task.create', { id: id.R1, sectionId: id.S1, parentId: id.R, title: 'Kytky' }],
      ['task.complete', { id: id.R1 }],
      ['task.complete', { id: id.R, today: '2026-12-04' }],
      ['task.update', { id: id.R, repeat: { unit: 'day', interval: 2, from: 'done' } }],
      ['task.move', { id: id.R, sectionId: id.S2, parentId: null, today: '2026-12-10' }],
      ['task.update', { id: id.R, due: null }],
    ]);
  });

  it('F4: hromadné akce (pod-úkoly, oddíl pro dokončené, jiný projekt, smazání)', async () => {
    const client = await ctx.signUp();
    /** @type {Record<string, string>} */
    const id = new Proxy({}, { get: (ids, name) => (ids[name] ??= uuid()) });
    await expectSameAsDomain(client, [
      [
        'project.create',
        {
          id: id.P,
          name: 'Byt',
          sections: [
            { id: id.S1, name: 'Úkoly' },
            { id: id.S2, name: 'Backlog' },
            { id: id.S3, name: 'Hotovo' },
          ],
          doneSectionId: id.S3,
        },
      ],
      ['project.create', { id: id.Q, name: 'Chata', sections: [{ id: id.Q1, name: 'Úkoly' }] }],
      ['task.create', { id: id.A, sectionId: id.S1, title: 'A' }],
      ['task.create', { id: id.A1, sectionId: id.S1, parentId: id.A, title: 'A1' }],
      ['task.create', { id: id.B, sectionId: id.S1, title: 'B' }],
      ['task.create', { id: id.C, sectionId: id.S1, title: 'C', due: '2026-12-04' }],
      ['task.updateMany', { ids: [id.A1, id.B], priority: 'medium', due: '2026-12-31' }],
      ['task.completeMany', { ids: [id.A1, id.C], today: '2026-12-10' }],
      ['task.moveMany', { ids: [id.A1, id.B], sectionId: id.S2, today: '2026-12-10' }],
      ['task.completeMany', { ids: [id.A, id.B] }],
      ['task.moveMany', { ids: [id.A, id.C], sectionId: id.Q1 }],
      ['task.deleteMany', { ids: [id.A1, id.B] }],
    ]);
  });

  it('každý požadavek z COMMAND_HTTP prošel aspoň jednou', () => {
    expect([...covered].sort()).toEqual(Object.keys(COMMAND_HTTP).sort());
  });
});

/** Typy příkazů, které prošly `expectSameAsDomain` (pokrytí tabulky ověří poslední test). */
const covered = new Set();

/**
 * Každý krok jako požadavek z COMMAND_HTTP: stav serveru po něm = stav z domény. Stav po kroku je
 * stavem před dalším krokem: čte se jednou, i kvůli limitu čtení projektu (TS47,
 * `PROJECT_READ_LIMIT`), do kterého se celý průchod musí vejít.
 * @param {import('./helpers.js').Client} client
 * @param {Array<[keyof typeof COMMANDS, Record<string, unknown>]>} steps
 */
async function expectSameAsDomain(client, steps) {
  let state = await serverState(client);
  for (const [type, rawInput] of steps) {
    covered.add(type);
    const input = parseInput(type, rawInput);
    const expected = applyChanges(state, executeCommand(type, state, input, new Date()).changes);
    const [method, path, body] = COMMAND_HTTP[type](input);
    const res = await client.request(method, path, body);
    expect(res.statusCode, `${type}: ${method} ${path} → ${res.body}`).toBe(200);
    state = await serverState(client);
    expect(normalize(state), `${type}: ${method} ${path}`).toEqual(normalize(expected));
  }
}
