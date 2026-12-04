import { createState, localDateString } from '@onward/domain';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from './client.js';
import { keys } from './keys.js';

/** Přihlášený uživatel, nebo `null`. */
export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        const data = await api.get('/api/auth/me');
        return data.user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Infinity,
    retry: false,
  });
}

/** Souhrny projektů (S1, S4, navigace, D3). Aktivní projekty vždy včetně oddílů. */
export function projectsQueryOptions(status) {
  return {
    queryKey: keys.projects(status),
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ status, today: localDateString() });
      if (status === 'active') params.set('include', 'sections');
      const data = await api.get(`/api/projects?${params}`, { signal });
      return data.projects;
    },
    staleTime: 15_000,
  };
}

export function useProjects(status) {
  return useQuery(projectsQueryOptions(status));
}

/** Plochý doménový stav jednoho projektu. Cache drží `ProjectState`, ne JSON ze serveru. */
export function projectQueryOptions(id) {
  return {
    queryKey: keys.project(id),
    queryFn: async ({ signal }) => {
      const data = await api.get(`/api/projects/${id}`, { signal });
      return createState({ projects: [data.project], sections: data.sections, tasks: data.tasks });
    },
    // Mapy se nesmí „sdílet strukturálně“: aktualizace stavu = nový objekt s novými mapami.
    structuralSharing: false,
    staleTime: 10_000,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  };
}

export function useProject(id) {
  return useQuery(projectQueryOptions(id));
}
