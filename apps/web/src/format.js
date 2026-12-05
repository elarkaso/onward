import { t } from './i18n/index.js';

/**
 * Pomocné texty složené z katalogu. Volají `t` mimo hook: komponenta, která je použije,
 * musí sama volat `useT()`, aby se po změně jazyka překreslila.
 */

/** Počet s podstatným jménem: `count('tasks', 3)` → „3 úkoly“ / „3 tasks“. */
export const count = (kind, n) => t(`count.${kind}`, { count: n });

/** Toast po dokončení: „Dokončeno“ nebo „Dokončeno včetně 2 pod-úkolů“. */
export function completedMessage({ changes }) {
  // Jen nově dokončené: N16 přesun do oddílu pro dokončené mění i už hotové pod-úkoly.
  const upserts = changes.tasks?.upsert ?? [];
  const at = upserts[0]?.doneAt;
  const extra = upserts.filter((task) => task.done && task.doneAt === at).length - 1;
  return extra > 0 ? t('toast.completedWithSubtasks', { count: extra }) : t('toast.completed');
}

/** Počty pro D2: „3 oddíly a 16 úkolů“ (projekt) nebo „2 úkoly a 4 pod-úkoly“ (oddíl). */
export function describeDeletion({ sections = 0, tasks = 0, subtasks = 0 }, scope) {
  if (scope === 'project') {
    return t('list.and', { a: count('sections', sections), b: count('tasks', tasks + subtasks) });
  }
  return subtasks > 0
    ? t('list.and', { a: count('tasks', tasks), b: count('subtasks', subtasks) })
    : count('tasks', tasks);
}

export const initial = (name) => (name.trim()[0] ?? '?').toUpperCase();
