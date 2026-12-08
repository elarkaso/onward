import {
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { descendantIds } from '@onward/domain';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { occurrenceMessage } from '../../format.js';
import { useT } from '../../i18n/index.js';
import { collisionDetection, dropFor } from './dragGeometry.js';
import { useViewStore } from './viewStore.js';

const IDLE = { overId: null, side: null, depth: null, blocked: new Set() };
export const DragStateContext = createContext(IDLE);

const taskDndId = (id) => `t:${id}`;
export const sectionSortId = (id) => `s:${id}`;
const zoneDndId = (id) => `z:${id}`;

/** Šířka jedné úrovně zanoření v px (`--task-indent`); čte se při začátku tažení. */
function indentWidth() {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--task-indent');
  return Number.parseFloat(value) || 28;
}

/** @param {{ state: any, sectionIds: string[], rowsBySection: Map<string, any>,
 *   indentable: boolean, onLongPress?: (taskId: string) => void }} options */
export function useProjectDrag({ state, sectionIds, rowsBySection, indentable, onLongPress }) {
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
    const matches = (row) => row.task._id === data.taskId;
    const row = lists && (lists.open.find(matches) ?? lists.done.find(matches));
    origin.current = { depth: row?.depth ?? 0, indent: indentWidth() };
    setOverlayTask(task ?? null);
    setDrag({ ...IDLE, blocked: new Set(descendantIds(state, data.taskId)) });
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
    run('task.move', target, { message: occurrenceMessage });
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

  return {
    drag,
    overlayTask,
    dndProps: {
      sensors,
      collisionDetection,
      onDragStart,
      onDragMove,
      onDragEnd,
      onDragCancel: reset,
      accessibility: {
        screenReaderInstructions: { draggable: t('project.dnd.instructions') },
        announcements,
      },
    },
  };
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
    const onTouchStart =
      /** @type {import('react').TouchEventHandler<HTMLDivElement> | undefined} */ (
        listeners?.onTouchStart
      );
    return {
      gripProps: { ...attrs, ...listeners, ref: setActivatorNodeRef },
      rowProps: {
        ref: setRowRef,
        ...(draggable && onTouchStart ? { onTouchStart } : {}),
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
