import { createState } from '@onward/domain';
import { describe, expect, it } from 'vitest';
import { dropFor } from './dragGeometry.js';
import { sectionRows } from './model.js';

const task = (id, rank, parentId = null) => ({
  _id: id,
  title: id,
  sectionId: 's',
  parentId,
  rank,
  done: false,
  doneAt: null,
  priority: 'none',
  due: null,
  note: '',
});

// A › B, C
// Zkrácené fixtury (bez časových značek): přetypování přes `unknown`.
const state = createState(
  /** @type {Parameters<typeof createState>[0]} */ (
    /** @type {unknown} */ ({
      sections: [{ _id: 's', projectId: 'p', name: 'Úkoly', rank: 'a0' }],
      tasks: [task('A', 'a0'), task('B', 'a0', 'A'), task('C', 'a1')],
    })
  ),
);
const rowsBySection = new Map([
  ['s', sectionRows(state, 's', { expanded: new Set(['A']), lingering: new Set() })],
]);
const drop = (taskId, over, side, requestedDepth, blocked = new Set()) =>
  dropFor({ state, rowsBySection, taskId, blocked, requestedDepth }, over, side);

describe('dropFor (N13)', () => {
  it('nad vlastním řádkem: posun doleva vynoří, bez posunu se nic nemění', () => {
    const over = { type: 'task', taskId: 'B' };
    expect(drop('B', over, 'before', 1)).toEqual({ depth: 1, target: null });
    expect(drop('B', over, 'after', 0)).toEqual({
      depth: 0,
      target: { id: 'B', sectionId: 's', parentId: null, afterId: 'A' },
    });
  });

  it('nad podstromem taženého úkolu platí jeho původní místo', () => {
    // A táhne doprava nad svým dítětem B; nad A není nic, takže zůstává nahoře
    expect(drop('A', { type: 'task', taskId: 'B' }, 'after', 1, new Set(['B']))).toEqual({
      depth: 0,
      target: null,
    });
  });

  it('nad oddílem = konec oddílu na nejvyšší úrovni', () => {
    expect(drop('B', { type: 'zone', sectionId: 's' }, null, 3)).toEqual({
      depth: null,
      target: { id: 'B', sectionId: 's', parentId: null, afterId: undefined },
    });
  });
});
