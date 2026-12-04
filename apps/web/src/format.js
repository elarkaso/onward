/** Český tvar podle počtu: 1 → one, 2–4 → few, jinak many. */
export function plural(count, one, few, many) {
  if (count === 1) return one;
  if (count >= 2 && count <= 4) return few;
  return many;
}

export const oddilu = (n) => `${n} ${plural(n, 'oddíl', 'oddíly', 'oddílů')}`;
export const ukolu = (n) => `${n} ${plural(n, 'úkol', 'úkoly', 'úkolů')}`;
export const podukolu = (n) => `${n} ${plural(n, 'pod-úkol', 'pod-úkoly', 'pod-úkolů')}`;
/** Toast po dokončení: „Dokončeno“ nebo „Dokončeno včetně 2 pod-úkolů“. */
export function completedMessage({ changes }) {
  const extra = (changes.tasks?.upsert.length ?? 1) - 1;
  return extra > 0 ? `Dokončeno ${vcetnePodukolu(extra)}` : 'Dokončeno';
}

/** Druhý pád po „včetně“: „včetně 1 pod-úkolu“, „včetně 2 pod-úkolů“. */
export const vcetnePodukolu = (n) => `včetně ${n} ${n === 1 ? 'pod-úkolu' : 'pod-úkolů'}`;
export const otevrenych = (n) => `${n} ${plural(n, 'otevřený', 'otevřené', 'otevřených')}`;
export const projektu = (n) => `${n} ${plural(n, 'projekt', 'projekty', 'projektů')}`;
export const aktivnich = (n) => `${n} ${plural(n, 'aktivní', 'aktivní', 'aktivních')}`;
export const otevrenychUkolu = (n) =>
  `${n} ${plural(n, 'otevřený úkol', 'otevřené úkoly', 'otevřených úkolů')}`;

/** Počty pro D2: „3 oddíly a 16 úkolů“ (projekt) nebo „2 úkoly a 4 pod-úkoly“ (oddíl). */
export function describeDeletion({ sections = 0, tasks = 0, subtasks = 0 }, scope) {
  if (scope === 'project') return `${oddilu(sections)} a ${ukolu(tasks + subtasks)}`;
  return subtasks > 0 ? `${ukolu(tasks)} a ${podukolu(subtasks)}` : ukolu(tasks);
}

export const initial = (name) => (name.trim()[0] ?? '?').toUpperCase();

/** „3. 11. 2026“ z ISO časového razítka (místní čas). */
export function formatCreated(iso) {
  const date = new Date(iso);
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}
