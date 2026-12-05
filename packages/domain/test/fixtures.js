import { createHash } from 'node:crypto';
import { applyChanges, createState, executeCommand } from '../src/index.js';

export const NOW = new Date('2026-12-04T10:00:00.000Z');
export const LATER = new Date('2026-12-04T11:00:00.000Z');

/** Deterministické UUID (v4 tvar) odvozené z názvu, aby testy četly „lidsky“: id('Mléko'). */
export const id = (name) => {
  const h = createHash('sha1').update(name).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/**
 * Malý „svět“ pro testy: stav se staví skutečnými příkazy, stejně jako v aplikaci.
 */
export class World {
  constructor() {
    this.state = createState();
  }

  /** Spustí příkaz, promítne změny a vrátí je. */
  run(type, input, now = NOW) {
    const { changes } = executeCommand(type, this.state, input, now);
    this.state = applyChanges(this.state, changes);
    return changes;
  }

  project(name, { sections = [] } = {}) {
    this.run('project.create', {
      id: id(name),
      name,
      sections: [{ id: id(`${name}/Úkoly`), name: 'Úkoly' }],
    });
    for (const section of sections) {
      this.run('section.create', { id: id(section), projectId: id(name), name: section });
    }
    return this;
  }

  /** Přidá úkol na konec oddílu nebo pod rodiče. */
  task(title, sectionKey, parentTitle = null, extra = {}) {
    this.run('task.create', {
      id: id(title),
      sectionId: id(sectionKey),
      parentId: parentTitle ? id(parentTitle) : null,
      title,
      ...extra,
    });
    return this;
  }

  get(title) {
    return this.state.tasks.get(id(title));
  }
}
