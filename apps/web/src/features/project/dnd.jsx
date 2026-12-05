import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { descendantIds, projectDrop } from '@onward/domain';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { TaskRow } from './TaskRow.jsx';
import styles from './dnd.module.css';
import { useViewStore } from './viewStore.js';

const IDLE = { activeId: null, overId: null, side: null, depth: null, blocked: new Set() };
const DragStateContext = createContext(IDLE);

const taskDndId = (id) => `t:${id}`;
export const sectionSortId = (id) => `s:${id}`;
const zoneDndId = (id) => `z:${id}`;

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

/** Šířka jedné úrovně zanoření v px (`--task-indent`); čte se při začátku tažení. */
function indentWidth() {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--task-indent');
  return Number.parseFloat(value) || 28;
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

/**
 * Tažení (dnd-kit) pro celý projekt: řádky úkolů (v rámci oddílu i mezi oddíly; N13: posun
 * doprava / doleva mění zanoření), hlavičky oddílů. Myš, klávesnice a dotyk (dlouhý stisk 300 ms).
 * @param {{ state: any, sectionIds: string[], rowsBySection: Map<string, any>,
 *   indentable: boolean, horizontal?: boolean, onLongPress?: (taskId: string) => void,
 *   children: any }} props
 *   `indentable` = vodorovný posun mění hloubku (na mobilu a nástěnce ne: jen nejvyšší úroveň),
 *   `horizontal` = oddíly jsou sloupce vedle sebe (N14 nástěnka)
 */
export function ProjectDnd({
  state,
  sectionIds,
  rowsBySection,
  indentable,
  horizontal = false,
  onLongPress,
  children,
}) {
  const run = useCommand();
  const t = useT();
  const [drag, setDrag] = useState(IDLE);
  const [overlayTask, setOverlayTask] = useState(null);
  // Hloubka taženého řádku a šířka úrovně z doby začátku tažení (mění se jen posunem).
  const origin = useRef({ depth: 0, indent: 28 });

  const dropOf = (taskId, blocked, over, side, deltaX) =>
    dropFor(
      {
        state,
        rowsBySection,
        taskId,
        blocked,
        requestedDepth: indentable ? origin.current.depth + deltaX / origin.current.indent : 0,
      },
      over,
      side,
    );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const reset = useCallback(() => {
    setDrag(IDLE);
    setOverlayTask(null);
  }, []);

  const onDragStart = ({ active }) => {
    const data = active.data.current;
    if (data?.type !== 'task') return;
    const task = state.tasks.get(data.taskId);
    const lists = task ? rowsBySection.get(task.sectionId) : null;
    const row = lists && [...lists.open, ...lists.done].find((r) => r.task._id === data.taskId);
    origin.current = { depth: row?.depth ?? 0, indent: indentWidth() };
    setOverlayTask(task ?? null);
    setDrag({ ...IDLE, activeId: active.id, blocked: new Set(descendantIds(state, data.taskId)) });
  };

  const onDragMove = ({ active, collisions, delta }) => {
    const data = active.data.current;
    if (data?.type !== 'task') return;
    const hit = collisions?.[0];
    const overId = hit?.id ?? null;
    const side = hit?.data?.side ?? null;
    setDrag((prev) => {
      const over = hit?.data?.droppableContainer?.data.current;
      const depth = over ? dropOf(data.taskId, prev.blocked, over, side, delta.x).depth : null;
      return prev.overId === overId && prev.side === side && prev.depth === depth
        ? prev
        : { ...prev, overId, side, depth };
    });
  };

  const onDragEnd = (event) => {
    const { active, collisions, delta, activatorEvent } = event;
    const data = active.data.current;
    reset();

    if (data?.type === 'section') {
      const over = collisions?.[0]?.data?.droppableContainer?.data.current;
      if (over?.type !== 'section' || over.sectionId === data.sectionId) return;
      const from = sectionIds.indexOf(data.sectionId);
      const to = sectionIds.indexOf(over.sectionId);
      const afterId = to > from ? sectionIds[to] : to > 0 ? sectionIds[to - 1] : null;
      run('section.move', { id: data.sectionId, afterId });
      return;
    }
    if (data?.type !== 'task') return;

    // Dlouhý stisk bez pohybu = kontextové menu řádku (vize 3.2).
    const moved = Math.abs(delta.x) + Math.abs(delta.y);
    if (activatorEvent?.type === 'touchstart' && moved < 8) {
      onLongPress?.(data.taskId);
      return;
    }
    const hit = collisions?.[0];
    const over = hit?.data?.droppableContainer?.data.current;
    if (!over) return;
    const blocked = new Set(descendantIds(state, data.taskId));
    const { target } = dropOf(data.taskId, blocked, over, hit.data.side, delta.x);
    if (!target) return;
    // Nový rodič se rozbalí, aby přesunutý úkol zůstal vidět (jako u Ctrl+]).
    if (target.parentId) useViewStore.getState().setExpanded(target.parentId, true);
    run('task.move', target);
  };

  // Hlášení pro čtečky obrazovky: název úkolu / oddílu místo výchozích anglických hlášek dnd-kit.
  const nameOf = (item) => {
    const data = item?.data.current;
    if (data?.type === 'task') return state.tasks.get(data.taskId)?.title;
    if (data?.type === 'section' || data?.type === 'zone') {
      return state.sections.get(data.sectionId)?.name;
    }
    return undefined;
  };
  const announcements = {
    onDragStart: ({ active }) => t('project.dnd.start', { name: nameOf(active) }),
    onDragOver: ({ active, over }) =>
      over ? t('project.dnd.over', { name: nameOf(active), over: nameOf(over) }) : undefined,
    onDragEnd: ({ active }) => t('project.dnd.end', { name: nameOf(active) }),
    onDragCancel: ({ active }) => t('project.dnd.cancel', { name: nameOf(active) }),
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={reset}
      accessibility={{
        screenReaderInstructions: { draggable: t('project.dnd.instructions') },
        announcements,
      }}
    >
      <DragStateContext.Provider value={drag}>
        <SortableContext
          items={sectionIds.map(sectionSortId)}
          strategy={horizontal ? horizontalListSortingStrategy : verticalListSortingStrategy}
        >
          {children}
        </SortableContext>
      </DragStateContext.Provider>
      <DragOverlay dropAnimation={null}>
        {overlayTask ? (
          <div className={styles.overlay} aria-hidden="true">
            <TaskRow task={overlayTask} depth={0} hasChildren={false} readOnly />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/**
 * Props pro `TaskRow`: tažení + cíl pro upuštění.
 * @param {boolean} locked jen pro čtení nebo řazení podle termínu / priority (N9)
 * @param {boolean} [inDoneSection] N16: hotové úkoly oddílu pro dokončené jsou jeho obsahem
 *   a jdou táhnout (vytažení ven je znovu otevře)
 */
export function useRowDnd(task, depth, locked, inDoneSection = false) {
  const drag = useContext(DragStateContext);
  const t = useT();
  const draggable = !locked && !(task.done && depth === 0 && !inDoneSection);
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    setActivatorNodeRef,
    isDragging,
  } = useDraggable({
    id: taskDndId(task._id),
    data: { type: 'task', taskId: task._id },
    disabled: !draggable,
    attributes: { roleDescription: t('project.dnd.roleDescription') },
  });
  // Vlastní řádek a podstrom zůstávají cílem: tažení na místě do stran mění zanoření (N13).
  const { setNodeRef: setDropRef } = useDroppable({
    id: taskDndId(task._id),
    data: { type: 'task', taskId: task._id },
    disabled: !draggable,
  });
  const setRowRef = useCallback(
    (node) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );
  const indicator = drag.overId === taskDndId(task._id) ? drag.side : null;
  const indicatorDepth = indicator ? drag.depth : null;

  return useMemo(() => {
    const { role: _role, tabIndex: _tabIndex, ...attrs } = attributes;
    return {
      gripProps: { ...attrs, ...listeners, ref: setActivatorNodeRef },
      rowProps: {
        ref: setRowRef,
        ...(draggable && listeners?.onTouchStart ? { onTouchStart: listeners.onTouchStart } : {}),
      },
      isDragging,
      indicator,
      indicatorDepth,
      draggable,
    };
  }, [
    attributes,
    listeners,
    setRowRef,
    setActivatorNodeRef,
    isDragging,
    indicator,
    indicatorDepth,
    draggable,
  ]);
}

/** Oddíl: řazení hlaviček + cíl pro upuštění úkolu (= konec oddílu). */
export function useSectionDnd(sectionId, readOnly) {
  const drag = useContext(DragStateContext);
  const t = useT();
  const sortable = useSortable({
    id: sectionSortId(sectionId),
    data: { type: 'section', sectionId },
    disabled: readOnly,
    attributes: { roleDescription: t('project.dnd.roleDescription') },
  });
  const { setNodeRef: setZoneRef } = useDroppable({
    id: zoneDndId(sectionId),
    data: { type: 'zone', sectionId },
    disabled: readOnly,
  });
  const { setNodeRef: setSortableRef } = sortable;
  const setNodeRef = useCallback(
    (node) => {
      setSortableRef(node);
      setZoneRef(node);
    },
    [setSortableRef, setZoneRef],
  );
  const { role: _role, tabIndex: _tabIndex, ...attrs } = sortable.attributes;
  return {
    gripProps: { ...attrs, ...sortable.listeners, ref: sortable.setActivatorNodeRef },
    nodeProps: {
      ref: setNodeRef,
      style: {
        transform: CSS.Translate.toString(sortable.transform),
        transition: sortable.transition,
      },
    },
    isDragging: sortable.isDragging,
    isTaskOver: drag.overId === zoneDndId(sectionId),
  };
}
