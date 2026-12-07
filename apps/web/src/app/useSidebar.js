import { KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { stepListTarget } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { keys } from '../api/keys.js';
import { useMe, useProjects, useTrash, useView } from '../api/queries.js';
import { useToday } from '../api/today.js';
import { useCommand } from '../api/useCommand.js';
import { beginLogout } from './logoutIntent.js';
import { useUiStore } from './uiStore.js';

export function useSidebar() {
  const { pathname } = useLocation();
  const run = useCommand();
  const queryClient = useQueryClient();
  const { data: active = [] } = useProjects('active');
  const { data: archived } = useProjects('archived');
  const { data: user } = useMe();
  const { data: today } = useView('today');
  const day = useToday();
  const { data: trash } = useTrash();
  const open = useUiStore((s) => s.sidebarOpen);
  const { setSidebarOpen, openNewProject, openPalette, openShortcuts, openTransfer } =
    useUiStore.getState();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const projectIds = active.map((project) => project._id);

  // Nový den (půlnoc, návrat do záložky): souhrny projektů mají počty „po termínu“ a „dnes“ podle dne.
  const shownDay = useRef(day);
  useEffect(() => {
    if (shownDay.current === day) return;
    shownDay.current = day;
    void queryClient.invalidateQueries({ queryKey: keys.allProjects });
  }, [day, queryClient]);

  // Výsuvný panel se po přechodu na jinou stránku zavře.
  useEffect(() => setSidebarOpen(false), [pathname, setSidebarOpen]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && setSidebarOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setSidebarOpen]);

  function onItemKeyDown(event, id) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const target = stepListTarget(active, id, event.key === 'ArrowUp' ? 'up' : 'down');
    if (!target) return;
    run('project.move', target);
    requestAnimationFrame(() => {
      /** @type {HTMLElement | null} */
      const item = document.querySelector(`[data-nav-id="${id}"]`);
      item?.focus();
    });
  }

  function onDragEnd({ active: dragged, over }) {
    if (!over || dragged.id === over.id) return;
    const from = projectIds.indexOf(dragged.id);
    const to = projectIds.indexOf(over.id);
    const afterId = to > from ? projectIds[to] : to > 0 ? projectIds[to - 1] : null;
    run('project.move', { id: dragged.id, afterId });
  }

  return {
    active,
    archivedCount: archived?.length,
    email: user?.email,
    // Dokončený úkol zůstane v pohledu přeškrtnutý, ale „Dnes“ ho už nepočítá.
    todayCount: today?.tasks.filter((task) => !task.done).length ?? 0,
    trashCount: trash?.items.length ?? 0,
    open,
    close: () => setSidebarOpen(false),
    openNewProject,
    openPalette,
    openShortcuts,
    openTransfer,
    logout: beginLogout,
    sensors,
    projectIds,
    onItemKeyDown,
    onDragEnd,
  };
}
