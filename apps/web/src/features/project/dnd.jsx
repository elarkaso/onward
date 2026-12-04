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
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { descendantIds, dropTarget, siblingsOf } from '@onward/domain';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { useT } from '../../i18n/index.js';
import { TaskRow } from './TaskRow.jsx';
import styles from './dnd.module.css';

const IDLE = { activeId: null, overId: null, side: null, blocked: new Set() };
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

/** Úkol se na místě `side` řádku `overId` (nebo na konci oddílu) → vstup `task.move`; `null`, pokud se nic nemění. */
export function moveFromDrop(state, taskId, over, side) {
  const task = state.tasks.get(taskId);
  if (!task) return null;
  if (over.type === 'task') {
    const target = dropTarget(state, taskId, over.taskId, side);
    if (!target) return null;
    const siblings = siblingsOf(state, target.sectionId, target.parentId).filter(
      (t) => t._id !== taskId,
    );
    const index =
      target.afterId === null ? -1 : siblings.findIndex((t) => t._id === target.afterId);
    const prev = siblingsOf(state, task.sectionId, task.parentId);
    const prevIndex = prev.findIndex((t) => t._id === taskId);
    const unchanged =
      target.sectionId === task.sectionId &&
      target.parentId === task.parentId &&
      prevIndex - 1 === index;
    return unchanged ? null : target;
  }
  return { id: taskId, sectionId: over.sectionId, parentId: null, afterId: undefined };
}

/**
 * Tažení (dnd-kit) pro celý projekt: řádky úkolů (v rámci oddílu i mezi oddíly, jen přeřazení),
 * hlavičky oddílů. Myš, klávesnice a dotyk (dlouhý stisk 300 ms).
 */
export function ProjectDnd({ state, sectionIds, onLongPress, children }) {
  const run = useCommand();
  const t = useT();
  const [drag, setDrag] = useState(IDLE);
  const [overlayTask, setOverlayTask] = useState(null);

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
    setOverlayTask(state.tasks.get(data.taskId) ?? null);
    setDrag({ ...IDLE, activeId: active.id, blocked: new Set(descendantIds(state, data.taskId)) });
  };

  const onDragMove = ({ active, collisions }) => {
    if (active.data.current?.type !== 'task') return;
    const hit = collisions?.[0];
    const overId = hit?.id ?? null;
    const side = hit?.data?.side ?? null;
    setDrag((prev) =>
      prev.overId === overId && prev.side === side ? prev : { ...prev, overId, side },
    );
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
    const target = moveFromDrop(state, data.taskId, over, hit.data.side);
    if (target) run('task.move', target);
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
          strategy={verticalListSortingStrategy}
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

/** Props pro `TaskRow`: tažení + cíl pro upuštění. */
/** @param {boolean} locked jen pro čtení nebo řazení podle termínu / priority (N9) */
export function useRowDnd(task, depth, locked) {
  const drag = useContext(DragStateContext);
  const t = useT();
  const draggable = !locked && !(task.done && depth === 0);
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
  const { setNodeRef: setDropRef } = useDroppable({
    id: taskDndId(task._id),
    data: { type: 'task', taskId: task._id },
    disabled: !draggable || drag.blocked.has(task._id) || drag.activeId === taskDndId(task._id),
  });
  const setRowRef = useCallback(
    (node) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );
  const indicator = drag.overId === taskDndId(task._id) ? drag.side : null;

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
      draggable,
    };
  }, [attributes, listeners, setRowRef, setActivatorNodeRef, isDragging, indicator, draggable]);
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
