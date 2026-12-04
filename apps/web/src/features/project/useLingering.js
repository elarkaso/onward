import { useEffect, useMemo, useRef, useState } from 'react';

const LINGER_MS = 600;

/**
 * Právě dokončené úkoly nejvyšší úrovně zůstanou 600 ms v seznamu (přeškrtnuté) a teprve potom
 * se přesunou do „Dokončené (n)“. Rozdíl se zjišťuje při vykreslení, aby řádek neproblikl.
 * @param {Map<string, import('@onward/domain').Task>} tasks
 * @returns {Set<string>}
 */
export function useLingering(tasks) {
  const doneNow = useMemo(() => {
    const ids = new Set();
    for (const task of tasks.values()) if (task.done && task.parentId === null) ids.add(task._id);
    return ids;
  }, [tasks]);

  const [previous, setPrevious] = useState(null);
  const [lingering, setLingering] = useState(() => new Set());
  const timers = useRef(new Map());

  if (previous !== doneNow) {
    setPrevious(doneNow);
    if (previous) {
      const added = [...doneNow].filter((id) => !previous.has(id));
      if (added.length) setLingering(new Set([...lingering, ...added]));
    }
  }

  useEffect(() => {
    for (const id of lingering) {
      if (timers.current.has(id)) continue;
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          setLingering((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
        }, LINGER_MS),
      );
    }
  }, [lingering]);

  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
    },
    [],
  );

  return lingering;
}
