/** Klíče cache TanStack Query (architektura 5.2). */
export const keys = {
  me: ['me'],
  /** Souhrny projektů pro S1, S4, navigaci a D3. */
  projects: (status) => ['projects', status],
  allProjects: ['projects'],
  /** Plochý stav jednoho projektu (`ProjectState`). */
  project: (id) => ['project', id],
};
