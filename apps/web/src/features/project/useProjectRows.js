import { archivedSectionsOf, sectionsOf } from '@onward/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sectionRows } from './model.js';
import { focusRowById } from './rowDom.js';
import { useLingering } from './useLingering.js';
import { useViewStore } from './viewStore.js';

/** Odvozené řádky seznamu i nástěnky a jedna společná zastávka klávesy Tab. */
export function useProjectRows(state, projectId, { board, mobile, doneSectionId, sort, hideDone }) {
  const expanded = useViewStore((s) => s.expanded);
  const doneOpen = useViewStore((s) => s.doneOpen);
  const lingering = useLingering(state.tasks);

  const sections = useMemo(() => sectionsOf(state, projectId), [state, projectId]);
  const sectionIds = useMemo(() => sections.map((s) => s._id), [sections]);
  const archivedCount = useMemo(
    () => archivedSectionsOf(state, projectId).length,
    [state, projectId],
  );

  const rowsBySection = useMemo(() => {
    const map = new Map();
    for (const section of sections) {
      map.set(
        section._id,
        sectionRows(state, section._id, {
          expanded,
          lingering,
          // Mobil a nástěnka: jen úkoly nejvyšší úrovně, pod-úkoly jako `n/m`.
          topLevelOnly: mobile || board,
          sort,
          hideDone,
          doneSection: section._id === doneSectionId,
        }),
      );
    }
    return map;
  }, [state, sections, expanded, lingering, mobile, board, sort, hideDone, doneSectionId]);

  // Roving tabindex: jedna zastávka Tab pro celý seznam (i nástěnku).
  const flatIds = useMemo(() => {
    const ids = [];
    for (const section of sections) {
      if (section.collapsed) continue;
      const rows = rowsBySection.get(section._id);
      for (const row of rows.open) ids.push(row.task._id);
      if (doneOpen.has(section._id)) for (const row of rows.done) ids.push(row.task._id);
    }
    return ids;
  }, [sections, rowsBySection, doneOpen]);
  const [roving, setRoving] = useState(null);
  const tabbableId = flatIds.includes(roving) ? roving : (flatIds[0] ?? null);

  // Zmizí-li řádek s fokusem (dokončený úkol odplul do „Dokončené“, smazání), fokus se přesune na souseda.
  const previousFlat = useRef(flatIds);
  const lastFocused = useRef(null);
  useEffect(() => {
    const last = lastFocused.current;
    if (last && !flatIds.includes(last)) {
      const index = previousFlat.current.indexOf(last);
      const candidate = flatIds[Math.min(Math.max(index, 0), flatIds.length - 1)] ?? null;
      lastFocused.current = candidate;
      setRoving(candidate);
      const active = document.activeElement;
      if (candidate && (!active || active === document.body)) {
        requestAnimationFrame(() => focusRowById(candidate));
      }
    }
    previousFlat.current = flatIds;
  }, [flatIds]);

  const setRovingTask = useCallback((task) => {
    lastFocused.current = task._id;
    setRoving(task._id);
  }, []);
  return {
    sections,
    sectionIds,
    archivedCount,
    rowsBySection,
    lingering,
    flatIds,
    tabbableId,
    setRovingTask,
  };
}
