import { replaceLabel } from '../labels.js';
import { ChangeSet } from '../state.js';

/**
 * F3: změní štítek `name` na všech úkolech ve stavu (`null` = odebere ho). Stav obsahuje úkoly
 * se štítkem ze všech projektů účtu (`commandReads`). Štítek je údaj účtu, ne obsah projektu,
 * proto se mění i v archivovaných projektech a oddílech (výjimka z I5): jinak by v nich zůstal
 * a filtr hledání by ho dál nabízel. Jeden příkaz = jedna operace = jedno „Zpět“.
 * @param {import('../state.js').ProjectState} state
 * @param {string} name
 * @param {string | null} replacement
 * @param {Date} now
 */
function relabel(state, name, replacement, now) {
  const iso = now.toISOString();
  const changes = new ChangeSet();
  for (const task of state.tasks.values()) {
    if (!task.labels?.includes(name)) continue;
    const { labels: _previous, ...rest } = task;
    const labels = replaceLabel(task.labels, name, replacement);
    changes.upsert('tasks', { ...rest, ...(labels.length ? { labels } : {}), updatedAt: iso });
  }
  return changes.toJSON();
}

/** F3: přejmenuje štítek; když úkol už má štítek `newName`, oba se sloučí. */
export function renameLabel(state, { name, newName }, now) {
  return relabel(state, name, newName, now);
}

/** F3: odebere štítek ze všech úkolů. */
export function deleteLabel(state, { name }, now) {
  return relabel(state, name, null, now);
}
