import { commandReads, executeCommand, parseInput } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { loadCommandState, loadProjectState } from '../src/db/project-state.js';
import { assertLoadedFully } from '../src/db/run-command.js';
import { useApp, uuid } from './helpers.js';

const ctx = useApp();
const NOW = new Date('2026-12-06T10:00:00Z');

/**
 * Projekt Byt: Úkoly (T1 › T1a, T1b › T1b1 ✓; T2; T3 ✓), Backlog (B1 › B1a ✓; B2),
 * Hotovo = oddíl pro dokončené (B3 ✓ z Backlogu, H1 ✓), Staré (archivovaný, S1).
 * Chata: Úkoly (C1 › C1a). Archiv (archivovaný projekt): Úkoly (Z1).
 * Stejný svět jako `packages/domain/test/reads.test.js`, tady ale v MongoDB přes API.
 */
async function world() {
  const client = await ctx.signUp();
  const ownerId = (await client.get('/api/auth/me')).data.user.id;
  const byt = await client.createProject('Byt');
  const sections = {
    ukoly: byt.sectionId,
    backlog: await client.createSection(byt.id, 'Backlog'),
    hotovo: await client.createSection(byt.id, 'Hotovo'),
    stare: await client.createSection(byt.id, 'Staré'),
  };
  const chata = await client.createProject('Chata');
  const archiv = await client.createProject('Archiv');
  sections.chata = chata.sectionId;
  sections.archiv = archiv.sectionId;

  const t = {};
  const add = async (name, section, parent) => {
    t[name] = await client.createTask(
      sections[section],
      name,
      parent ? { parentId: t[parent] } : {},
    );
  };
  await add('T1', 'ukoly');
  await add('T1a', 'ukoly', 'T1');
  await add('T1b', 'ukoly', 'T1');
  await add('T1b1', 'ukoly', 'T1b');
  await add('T2', 'ukoly');
  await add('T3', 'ukoly');
  await add('B1', 'backlog');
  await add('B1a', 'backlog', 'B1');
  await add('B2', 'backlog');
  await add('B3', 'backlog');
  await add('H1', 'hotovo');
  await add('S1', 'stare');
  await add('C1', 'chata');
  await add('C1a', 'chata', 'C1');
  await add('Z1', 'archiv');
  await client.put(`/api/projects/${byt.id}/done-section`, { sectionId: sections.hotovo });
  for (const name of ['T1b1', 'T3', 'B1a', 'B3', 'H1']) {
    await client.post(`/api/tasks/${t[name]}/complete`);
  }
  await client.post(`/api/sections/${sections.stare}/archive`);
  await client.post(`/api/projects/${archiv.id}/archive`);
  return { ownerId, projectIds: [byt.id, chata.id, archiv.id], sections, tasks: t };
}

function outcome(type, state, input) {
  try {
    const { changes } = executeCommand(type, state, input, NOW);
    for (const change of Object.values(changes)) {
      change.upsert.sort((a, b) => (a._id < b._id ? -1 : 1));
      change.remove.sort();
    }
    return { changes };
  } catch (error) {
    if (!error.code) throw error;
    return { error: error.code };
  }
}

describe('stav příkazu z MongoDB (TS14)', () => {
  it('příkaz nad načtenou částí dává stejné změny jako nad celými projekty', async () => {
    const { ownerId, projectIds, sections, tasks } = await world();
    const { db } = ctx.mongo;
    const scope = { projectIds };
    const full = await loadProjectState(db, ownerId, scope);
    const taskIds = Object.values(tasks);
    const sectionIds = Object.values(sections);

    const inputs = [];
    for (const id of taskIds) {
      inputs.push(['task.update', { id, title: 'Jiný' }]);
      for (const type of ['task.complete', 'task.reopen', 'task.delete'])
        inputs.push([type, { id }]);
      for (const sectionId of sectionIds) {
        for (const parentId of [null, tasks.T1, tasks.T1b, tasks.B1, tasks.C1, id]) {
          inputs.push(['task.move', { id, sectionId, parentId, afterId: null }]);
        }
      }
    }
    for (const sectionId of sectionIds) {
      for (const parentId of [null, ...taskIds]) {
        const input = { id: uuid(), sectionId, parentId, title: 'Nový' };
        inputs.push(['task.create', input]);
      }
      inputs.push(['section.delete', { id: sectionId }]);
      inputs.push(['section.archive', { id: sectionId }]);
    }
    for (const id of projectIds) {
      inputs.push(['project.delete', { id }]);
      inputs.push(['project.doneSection', { id, sectionId: sections.backlog }]);
    }

    let changed = 0;
    for (const [type, input] of inputs) {
      const parsed = parseInput(type, input);
      const { state, partial } = await loadCommandState(
        db,
        ownerId,
        scope,
        commandReads(type, parsed),
      );
      const result = outcome(type, state, input);
      expect(result, `${type} ${JSON.stringify(input)}`).toEqual(outcome(type, full, input));
      if (result.changes) {
        assertLoadedFully(partial, result.changes);
        changed += 1;
      }
    }
    expect(changed).toBeGreaterThan(150);
  });

  it('úprava úkolu načte jen ten úkol; sourozenci jen s poli pro pořadí', async () => {
    const { ownerId, projectIds, sections, tasks } = await world();
    const { db } = ctx.mongo;
    const scope = { projectIds };

    const update = await loadCommandState(
      db,
      ownerId,
      scope,
      commandReads('task.update', { id: tasks.T2 }),
    );
    expect([...update.state.tasks.keys()]).toEqual([tasks.T2]);
    expect(update.state.tasks.get(tasks.T2).title).toBe('T2');

    const create = await loadCommandState(
      db,
      ownerId,
      scope,
      commandReads('task.create', { id: uuid(), sectionId: sections.ukoly, parentId: null }),
    );
    // T3 je hotový, a proto v oddílu Hotovo (N16).
    expect([...create.partial].sort()).toEqual([tasks.T1, tasks.T2].sort());
    expect(Object.keys(create.state.tasks.get(tasks.T2)).sort()).toEqual(
      ['_id', 'parentId', 'projectId', 'rank', 'sectionId'].sort(),
    );
    // Změnit sourozence načteného jen kvůli pořadí nejde.
    const changes = { tasks: { upsert: [{ _id: tasks.T2 }], remove: [] } };
    expect(() => assertLoadedFully(create.partial, changes)).toThrow(/only for ordering/);

    // Cizí vlastník nedostane nic (I8).
    const other = await loadCommandState(
      db,
      'cizi',
      scope,
      commandReads('task.complete', { id: tasks.T1 }),
    );
    expect(other.state.tasks.size).toBe(0);
  });
});
