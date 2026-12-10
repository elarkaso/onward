import { useMemo } from 'react';
import { useCommand } from '../../api/useCommand.js';
import { count } from '../../format.js';
import { t } from '../../i18n/index.js';
import { useSelectionStore } from './selection.js';

/**
 * F4: hromadné akce nad vybranými úkoly. Každá je jeden příkaz (`task.*Many`): jedna změna ve
 * frontě offline a jedna operace pro „Zpět“ (toast). `ids` jsou v pořadí řádků; podle něj se
 * řadí i přesunuté úkoly. Po dokončení, přesunu a smazání se výběr zruší (řádky zmizí nebo
 * odejdou jinam), po změně termínu a priority zůstane pro další akci.
 */
export function useBulkActions() {
  const run = useCommand();

  return useMemo(() => {
    const tasks = (ids) => count('tasks', ids.length);
    const clear = () => useSelectionStore.getState().clear();
    return {
      complete(/** @type {string[]} */ ids) {
        clear();
        return run(
          'task.completeMany',
          { ids },
          { message: t('bulk.toast.completed', { tasks: tasks(ids) }) },
        );
      },

      remove(/** @type {string[]} */ ids) {
        clear();
        return run(
          'task.deleteMany',
          { ids },
          { message: t('bulk.toast.deleted', { tasks: tasks(ids) }) },
        );
      },

      setPriority(/** @type {string[]} */ ids, /** @type {string} */ priority) {
        const message =
          priority === 'none'
            ? t('bulk.toast.priorityNone', { tasks: tasks(ids) })
            : t('bulk.toast.priority', {
                priority: t(`priority.${priority}`),
                tasks: tasks(ids),
              });
        return run('task.updateMany', { ids, priority }, { message });
      },

      /** `message` z nabídky termínu („Termín: zítra“) doplněný o počet úkolů. */
      setDue(
        /** @type {string[]} */ ids,
        /** @type {string | null} */ due,
        /** @type {string} */ message,
      ) {
        return run(
          'task.updateMany',
          { ids, due },
          { message: t('bulk.toast.withCount', { message, tasks: tasks(ids) }) },
        );
      },

      /**
       * Přesun na konec oddílu (i do jiného projektu: `targetProjectId`).
       * @param {string[]} ids
       * @param {{ _id: string, name: string }} section
       * @param {string | undefined} targetProjectId
       */
      move(ids, section, targetProjectId) {
        clear();
        return run(
          'task.moveMany',
          { ids, sectionId: section._id },
          {
            targetProjectId,
            message: t('bulk.toast.moved', { name: section.name, tasks: tasks(ids) }),
          },
        );
      },
    };
  }, [run]);
}
