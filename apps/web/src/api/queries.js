import { createState, localDateString } from '@onward/domain';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client.js';
import { keys } from './keys.js';
import { useToday } from './today.js';
import { deriveView } from './viewCache.js';

/** N11: jak se na tomto serveru zakládají účty (`open` | `code` | `closed`). */
export function useAuthConfig() {
  return useQuery({
    queryKey: keys.authConfig,
    queryFn: () => api.get('/api/auth/config'),
    staleTime: Infinity,
  });
}

/** Dotaz na přihlášeného uživatele (`null` = nepřihlášen). */
function meQueryOptions() {
  return {
    queryKey: keys.me,
    queryFn: async ({ signal }) => {
      try {
        const data = await api.get('/api/auth/me', { signal });
        return data.user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Infinity,
    retry: false,
  };
}

/** Přihlášený uživatel, nebo `null`. */
export function useMe() {
  return useQuery(meQueryOptions());
}

/**
 * F1: tarif účtu, jeho kvóty a čerpání (`/api/auth/plan`). Tarif se mění mimo aplikaci (konec
 * zkušební doby, správce přes CLI), proto se po minutě načte znovu (návrat do okna, nová stránka).
 */
export function planQueryOptions() {
  return {
    queryKey: keys.plan,
    /** @returns {Promise<PlanInfo>} */
    queryFn: ({ signal }) => api.get('/api/auth/plan', { signal }),
    staleTime: 60_000,
  };
}

/**
 * @typedef {{ id: 'free' | 'paid', trial: boolean, until: string | null,
 *   features: { liveSync: boolean, upcomingDays: number } }} Plan
 * @typedef {{ plan: Plan, quotas: Record<string, number>, usage: Record<string, number> }} PlanInfo
 */

/**
 * F1: tarif přihlášeného účtu z posledního načtení (`/api/auth/plan`), do té doby z přihlášení
 * (`/api/auth/me`). Volba `{ refresh: true }` načte čerpání znovu při každém zobrazení.
 * @param {{ refresh?: boolean }} [options]
 */
export function usePlan({ refresh = false } = {}) {
  // Jen čte přihlášeného uživatele z cache (načítá ho AuthGate), sám ho nenačítá.
  const { data } = useQuery({ ...meQueryOptions(), enabled: false });
  const user = /** @type {{ plan?: Plan } | null | undefined} */ (data);
  const query = useQuery({
    ...planQueryOptions(),
    ...(refresh ? { staleTime: 0 } : {}),
    enabled: Boolean(user),
  });
  return {
    /** @type {Plan | undefined} */
    plan: query.data?.plan ?? user?.plan,
    query,
  };
}

/**
 * Tarif z cache bez Reactu (živá synchronizace). `undefined` = zatím neznámý.
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @returns {Plan | undefined}
 */
export function cachedPlan(queryClient) {
  return (
    /** @type {PlanInfo | undefined} */ (queryClient.getQueryData(keys.plan))?.plan ??
    /** @type {{ plan?: Plan } | null | undefined} */ (queryClient.getQueryData(keys.me))?.plan
  );
}

/** TS7: přihlášená zařízení (toto první). */
export function useSessions() {
  return useQuery({
    queryKey: keys.sessions,
    queryFn: async ({ signal }) => (await api.get('/api/auth/sessions', { signal })).sessions,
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

/**
 * N4: „Dnes“ (po termínu + dnes) a „Nadcházející“. Klient posílá své místní datum.
 * N23: `days` (jen „Nadcházející“) je součástí URL i klíče, takže každý rozsah má vlastní cache.
 * N27: „Bez termínu“ (`nodue`) data nepotřebuje.
 * @param {'today' | 'upcoming' | 'nodue'} name
 * @param {{ today?: string, days?: number }} [options]
 */
export function viewQueryOptions(name, { today = localDateString(), days } = {}) {
  if (name === 'nodue') {
    return {
      queryKey: keys.view(name),
      queryFn: ({ signal }) => api.get('/api/views/no-due', { signal }),
      staleTime: 0,
    };
  }
  const params = new URLSearchParams({ today });
  if (name === 'upcoming' && days !== undefined) params.set('days', String(days));
  return {
    queryKey: keys.view(name, today, name === 'upcoming' ? days : undefined),
    queryFn: ({ signal }) => api.get(`/api/views/${name}?${params}`, { signal }),
    // Pohled skládá úkoly ze všech projektů; při každém otevření stránky se načte znovu.
    staleTime: 0,
  };
}

/**
 * @param {'today' | 'upcoming' | 'nodue'} name @param {number} [days] jen pro „Nadcházející“
 *
 * Datum bere z `useToday` (mění se o půlnoci a při návratu do záložky, TS53). Klíč nového
 * dne ještě nemá data, proto ho cache založí z posledních uložených dat téhož pohledu,
 * odvozených pro nový den (`deriveView`): offline se ukáže „Dnes“ z uložených úkolů místo
 * „není uloženo“, online se po chvíli nahradí odpovědí serveru.
 */
export function useView(name, days) {
  const queryClient = useQueryClient();
  const today = useToday();
  const seed = () => deriveView(queryClient, name, { today, days });
  return useQuery({
    ...viewQueryOptions(name, { today, days }),
    initialData: () => seed()?.data,
    initialDataUpdatedAt: () => seed()?.updatedAt,
  });
}

/** Minimální délka dotazu: jedno písmeno by vrátilo skoro všechno. */
export const SEARCH_MIN_LENGTH = 2;

/**
 * N5: hledání. Při psaní zůstanou vidět předchozí výsledky, dokud nepřijdou nové.
 * N24: `open` = jen otevřené úkoly (filtruje server před výběrem nejlepších výsledků).
 */
export function useSearch(query, { open = false } = {}) {
  const q = query.trim();
  return useQuery({
    queryKey: keys.search(q, open),
    queryFn: ({ signal }) =>
      api.get(`/api/search?q=${encodeURIComponent(q)}${open ? '&open=1' : ''}`, { signal }),
    enabled: q.length >= SEARCH_MIN_LENGTH,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

/** N6: obsah koše. */
export function useTrash() {
  return useQuery({
    queryKey: keys.trash,
    queryFn: ({ signal }) => api.get('/api/trash', { signal }),
    staleTime: 0,
  });
}
