import { childrenOf, indentTarget, outdentTarget, stepTarget, descendantIds } from '@onward/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { keys } from '../../api/keys.js';
import { useCommand } from '../../api/useCommand.js';
import { vcetnePodukolu } from '../../format.js';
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

    const actions = {
      state,

      complete(task) {
        if (task.done)
          return run('task.reopen', { id: task._id }, { message: 'Úkol znovu otevřen' });
        return run(
          'task.complete',
          { id: task._id },
          {
            message: ({ changes }) => {
              const extra = (changes.tasks?.upsert.length ?? 1) - 1;
              return extra > 0 ? `Dokončeno ${vcetnePodukolu(extra)}` : 'Dokončeno';
            },
          },
        );
      },

      remove(task) {
        return run('task.delete', { id: task._id }, { message: 'Úkol smazán' });
      },

      update(id, fields) {
        return run('task.update', { id, ...fields });
      },

      /** Zanořit pod předchozí sourozence; rodič se rozbalí, aby řádek zůstal vidět. */
      indent(taskId) {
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

      /** Alt+↑/↓. */
      step(taskId, direction) {
        const current = state();
        const target = current && stepTarget(current, taskId, direction);
        if (!target) return false;
        run('task.move', target);
        return true;
      },

      canIndent(taskId) {
        const current = state();
        return Boolean(current && indentTarget(current, taskId));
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
