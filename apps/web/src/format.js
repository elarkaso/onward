import { localDateString } from '@onward/domain';
import { weekdayDate } from './i18n/dates.js';
import { getLocale, t } from './i18n/index.js';

/**
 * Pomocné texty složené z katalogu. Volají `t` mimo hook: komponenta, která je použije,
 * musí sama volat `useT()`, aby se po změně jazyka překreslila.
 */

/** Počet s podstatným jménem: `count('tasks', 3)` → „3 úkoly“ / „3 tasks“. */
export const count = (kind, n) => t(`count.${kind}`, { count: n });

/**
 * F2: toast po dokončení výskytu opakovaného úkolu („Další termín: pá 11. 12.“), jinak `null`.
 * Výskyt poznáme podle změn příkazu: úkol zůstal otevřený s pravidlem a (u `task.move`) neodešel
 * do cílového oddílu.
 */
export function occurrenceMessage({ input, changes }) {
  const doc = changes?.tasks?.upsert?.find((task) => task._id === input?.id);
  if (!doc?.repeat || doc.done || !doc.due) return null;
  if (input.sectionId !== undefined && doc.sectionId === input.sectionId) return null;
  return t('repeat.toast.nextDue', { date: weekdayDate(doc.due, getLocale(), localDateString()) });
}

/** Toast po dokončení: „Dokončeno“, „Dokončeno včetně 2 pod-úkolů“ nebo „Další termín: …“ (F2). */
export function completedMessage({ input, changes }) {
  const next = occurrenceMessage({ input, changes });
  if (next) return next;
  // Jen nově dokončené: N16 přesun do oddílu pro dokončené mění i už hotové pod-úkoly.
  const upserts = changes?.tasks?.upsert ?? [];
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
