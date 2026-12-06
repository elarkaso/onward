import { closestCenter } from '@dnd-kit/core';
import { projectDrop } from '@onward/domain';

// Geometrie funguje bez Reactu; používá ji náhled i příkaz po upuštění.
const centerOf = (rect) => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
const contains = (rect, point) =>
  point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
const sideOf = (rect, point) => (point.y < rect.top + rect.height / 2 ? 'before' : 'after');

/**
 * Detekce kolize podle typu taženého prvku. Úkol: řádek pod ukazatelem (strana před / za podle
 * poloviny řádku), jinak oddíl pod ukazatelem (= konec oddílu). Oddíl: nejbližší jiný oddíl.
 */
export function collisionDetection(args) {
  const type = args.active.data.current?.type;
  if (type === 'section') {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (c) => c.data.current?.type === 'section',
      ),
    });
  }
  const point = args.pointerCoordinates ?? centerOf(args.collisionRect);
  const usable = args.droppableContainers.filter(
    (c) => !c.disabled && (c.data.current?.type === 'task' || c.data.current?.type === 'zone'),
  );
  const find = (kind) =>
    usable.find((c) => {
      const rect = args.droppableRects.get(c.id);
      return c.data.current?.type === kind && rect && contains(rect, point);
    });
  const toCollision = (container) => {
    const rect = args.droppableRects.get(container.id);
    return {
      id: container.id,
      data: { droppableContainer: container, value: 0, side: rect ? sideOf(rect, point) : 'after' },
    };
  };
  const row = find('task');
  if (row) return [toCollision(row)];
  const zone = find('zone');
  if (zone) return [toCollision(zone)];
  return closestCenter({ ...args, droppableContainers: usable })
    .slice(0, 1)
    .map((c) => {
      const container = usable.find((u) => u.id === c.id);
      return toCollision(container);
    });
}

/**
 * N13: kam úkol při upuštění padne. Nad řádkem úkolu rozhoduje i vodorovný posun
 * (projekce hloubky, `projectDrop` v doméně), nad oddílem je to konec oddílu.
 * @param {{ state: any, rowsBySection: Map<string, { open: any[], done: any[] }>,
 *   taskId: string, blocked: Set<string>, requestedDepth: number }} drag
 * @returns {{ depth: number | null, target: any }}
 */
export function dropFor({ state, rowsBySection, taskId, blocked, requestedDepth }, over, side) {
  if (over?.type === 'zone') {
    return {
      depth: null,
      target: { id: taskId, sectionId: over.sectionId, parentId: null, afterId: undefined },
    };
  }
  if (over?.type !== 'task') return { depth: null, target: null };
  const overTask = state.tasks.get(over.taskId);
  const lists = overTask ? rowsBySection.get(overTask.sectionId) : null;
  if (!lists) return { depth: null, target: null };
  // Řádek patří buď do otevřených, nebo do skupiny „Dokončené“; projekce jen v rámci jednoho seznamu.
  const list = lists.open.some((row) => row.task._id === over.taskId) ? lists.open : lists.done;
  const moving = (id) => id === taskId || blocked.has(id);
  const rows = list
    .filter((row) => !moving(row.task._id))
    .map((row) => ({ id: row.task._id, depth: row.depth }));
  let index;
  if (moving(over.taskId)) {
    // Ukazatel nad vlastním řádkem (nebo podstromem): mezera, odkud úkol vzešel. Tažení
    // na místě doprava / doleva tak zanoří / vynoří.
    const own = list.findIndex((row) => row.task._id === taskId);
    if (own === -1) return { depth: null, target: null };
    index = list.slice(0, own).filter((row) => !moving(row.task._id)).length;
  } else {
    const at = rows.findIndex((row) => row.id === over.taskId);
    if (at === -1) return { depth: null, target: null };
    index = side === 'after' ? at + 1 : at;
  }
  return projectDrop(state, {
    taskId,
    sectionId: overTask.sectionId,
    rows,
    index,
    depth: requestedDepth,
  });
}
