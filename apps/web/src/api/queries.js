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
 * F3: filtry `label`, `priority` (`none` | `low` | `medium` | `high`) a `due` (`overdue` | `today` |
 * `week` | `none`; počítá se od místního dneška klienta). Dotaz může být prázdný, je-li zadaný
 * aspoň jeden filtr; příliš krátký dotaz se pak neposílá.
 * @param {string} query
 * @param {{ open?: boolean, label?: string, priority?: string, due?: string }} [options]
 */
export function useSearch(query, { open = false, label = '', priority = '', due = '' } = {}) {
  const q = query.trim();
  const today = useToday();
  const filters = {
    ...(label ? { label } : {}),
    ...(priority ? { priority } : {}),
    ...(due ? { due, today } : {}),
  };
  const filtered = Object.keys(filters).length > 0;
  const sendQuery = q.length >= SEARCH_MIN_LENGTH;
  return useQuery({
    queryKey: keys.search(sendQuery ? q : '', open, filters),
    queryFn: ({ signal }) => {
      const params = [`q=${sendQuery ? encodeURIComponent(q) : ''}`];
      if (open) params.push('open=1');
      for (const [name, value] of Object.entries(filters)) {
        params.push(`${name}=${encodeURIComponent(value)}`);
      }
      return api.get(`/api/search?${params.join('&')}`, { signal });
    },
    enabled: sendQuery || filtered,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

/**
 * F3: štítky účtu (`{ name, open, total }`, podle názvu). `enabled: false` jen čte z cache
 * (detail úkolu je načte až při použití pole).
 * @param {{ enabled?: boolean }} [options]
 */
export function useLabels({ enabled = true } = {}) {
  return useQuery({
    enabled,
    queryKey: keys.labels,
    queryFn: async ({ signal }) => (await api.get('/api/labels', { signal })).labels,
    staleTime: 15_000,
  });
}

/**
 * F3: otevřené úkoly se štítkem z aktivních projektů a oddílů (jako „Bez termínu“, bez termínů
 * v klíči). Příkazy a „Zpět“ ho upravují v cache pohledů a po dokončení fronty ho obnoví server.
 * @param {string} name
 */
export function useLabelView(name) {
  return useQuery({
    queryKey: keys.labelView(name),
    queryFn: ({ signal }) =>
      api.get(`/api/views/label?${new URLSearchParams({ name })}`, { signal }),
    staleTime: 0,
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
