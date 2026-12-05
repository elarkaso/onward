import {
  childrenOf,
  columnStepTarget,
  descendantIds,
  indentTarget,
  outdentTarget,
  stepTarget,
} from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { keys } from '../../api/keys.js';
import { useCommand } from '../../api/useCommand.js';
import { completedMessage } from '../../format.js';
import { t } from '../../i18n/index.js';
import { showToast } from '../undo/store.js';
import { useViewPrefsStore } from './viewPrefs.js';
import { useViewStore } from './viewStore.js';

/**
 * Akce nad úkoly sdílené řádkem, menu, detailem a klávesnicí. Čte vždy aktuální stav z cache,
 * takže ji lze volat ze zastaralých closure (zkratky).
 * @param {string} projectId
 */
export function useTaskActions(projectId) {
  const queryClient = useQueryClient();
  const run = useCommand();

  return useMemo(() => {
    const state = () => queryClient.getQueryData(keys.project(projectId));
    // N9: zanoření a Alt+↑/↓ pracují s ručním pořadím, které při řazení podle termínu
    // nebo priority není vidět. Výsledek by působil náhodně, proto jsou vypnuté.
    const manualOrder = () =>
      (useViewPrefsStore.getState().byProject[projectId]?.sort ?? 'manual') === 'manual';
    const explainManualOnly = () => showToast({ message: t('projectView.manualOnly') });

    const actions = {
      state,

      complete(task) {
        if (task.done)
          return run('task.reopen', { id: task._id }, { message: t('toast.reopened') });
        return run('task.complete', { id: task._id }, { message: completedMessage });
      },

      remove(task) {
        return run('task.delete', { id: task._id }, { message: t('project.toast.taskDeleted') });
      },

      update(id, fields) {
        return run('task.update', { id, ...fields });
      },

      /** Zanořit pod předchozí sourozence; rodič se rozbalí, aby řádek zůstal vidět. */
      indent(taskId) {
        if (!manualOrder()) {
          explainManualOnly();
          return false;
        }
        const current = state();
        const target = current && indentTarget(current, taskId);
        if (!target) return false;
        useViewStore.getState().setExpanded(target.parentId, true);
        run('task.move', target);
        return true;
      },

      outdent(taskId) {
        const current = state();
        const target = current && outdentTarget(current, taskId);
        if (!target) return false;
        run('task.move', target);
        return true;
      },

      /**
       * Alt+↑/↓. Na nástěnce (`withinSection`) jen uvnitř sloupce; do sousedního sloupce
       * vede Alt+←/→.
       */
      step(taskId, direction, { withinSection = false } = {}) {
        if (!manualOrder()) {
          explainManualOnly();
          return false;
        }
        const current = state();
        const target = current && stepTarget(current, taskId, direction);
        if (!target) return false;
        if (withinSection && target.sectionId !== current.tasks.get(taskId)?.sectionId)
          return false;
        run('task.move', target);
        return true;
      },

      /**
       * N14: Alt+←/→ na nástěnce — karta do sousedního sloupce na stejnou výšku.
       * Vrací cílový oddíl a `applied` (změna je v cache), nebo `false`.
       */
      shiftColumn(taskId, direction) {
        if (!manualOrder()) {
          explainManualOnly();
          return false;
        }
        const current = state();
        const target = current && columnStepTarget(current, taskId, direction);
        if (!target) return false;
        // Do sbaleného sloupce by karta „zmizela“: sloupec se rozbalí.
        const section = current.sections.get(target.sectionId);
        if (section?.collapsed) run('section.collapse', { id: section._id, collapsed: false });
        return { sectionId: target.sectionId, applied: run('task.move', target).applied };
      },

      canIndent(taskId) {
        const current = state();
        return manualOrder() && Boolean(current && indentTarget(current, taskId));
      },

      canOutdent(taskId) {
        const current = state();
        return Boolean(current && outdentTarget(current, taskId));
      },

      hasChildren(taskId) {
        const current = state();
        return Boolean(current && childrenOf(current, taskId).length);
      },

      descendantCount(taskId) {
        const current = state();
        return current ? descendantIds(current, taskId).length : 0;
      },
    };
    return actions;
  }, [queryClient, run, projectId]);
}
