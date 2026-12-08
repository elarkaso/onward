import { onlineManager } from '@tanstack/react-query';
import {
  accountToken,
  isLogoutPending,
  subscribeAccountChange,
  subscribeLogout,
} from '../app/logoutIntent.js';
import { signOutOnUnauthorized } from '../features/auth/session.js';
import { api, isOwnChange } from './client.js';
import { invalidateDerived, keys } from './keys.js';
import { cachedPlan } from './queries.js';

const MAX_PROJECTS = 64;
const MIN_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

/**
 * N18: zpráva říká, co znovu načíst; nikdy nenahrazuje data projektu. Změny mezi
 * dvěma spojeními dožene nové `open`. Dokud má karta rozpracované příkazy (i offline),
 * sloučí čekající oznámení, aby čtením nepřepsala jejich optimistický stav.
 * F1: jen s tarifem, který živou synchronizaci obsahuje; bez něj se data načtou jako dřív
 * při návratu do okna a obnovení stránky.
 * @param {import('@tanstack/react-query').QueryClient} client
 */
export function subscribeLiveChanges(client) {
  const revision = accountToken();
  if (typeof EventSource === 'undefined' || isLogoutPending(revision)) return;

  const lifetime = new AbortController();
  const projects = new Set();
  let dirty = false;
  let all = false;
  let queued = false;
  /** @type {EventSource | null} */
  let source = null;
  let timer;
  let delay = MIN_RETRY_MS;
  const current = () => !lifetime.signal.aborted && accountToken() === revision;

  function queueRefresh() {
    if (!dirty || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!current() || !onlineManager.isOnline() || client.isMutating()) return;
      dirty = false;
      const refreshDerived = all || projects.size > 0;
      if (all) {
        void client.invalidateQueries({ queryKey: ['project'] });
      } else if (projects.size) {
        void client.invalidateQueries({
          queryKey: ['project'],
          predicate: ({ queryKey }) => projects.has(queryKey[1]),
        });
      }
      all = false;
      projects.clear();
      if (refreshDerived) invalidateDerived(client);
      else void client.invalidateQueries({ queryKey: keys.trash }); // prázdný rozsah = vysypání koše
    });
  }

  function disconnect() {
    clearTimeout(timer);
    timer = undefined;
    source?.close();
    source = null;
  }

  function stop() {
    lifetime.abort();
    disconnect();
    unsubscribeNetwork();
    unsubscribeMutations();
    unsubscribePlan();
    unsubscribeAccount();
    unsubscribeLogout();
  }

  function revoke(code) {
    if (!current()) return;
    stop();
    void signOutOnUnauthorized(client, code).catch((error) => {
      console.error('Could not clear offline data after revoking the session.', error);
    });
  }

  function connect() {
    if (!current() || source || !onlineManager.isOnline() || !liveSyncAllowed()) return;
    const stream = new EventSource('/api/events');
    source = stream;
    const active = () => current() && source === stream;

    stream.addEventListener('open', () => {
      if (!active()) return;
      delay = MIN_RETRY_MS;
      all = dirty = true;
      projects.clear();
      queueRefresh();
    });
    stream.addEventListener('change', (event) => {
      if (!active()) return;
      let change;
      try {
        change = JSON.parse(/** @type {MessageEvent<string>} */ (event).data);
      } catch {
        return;
      }
      if (!Array.isArray(change?.projectIds) || isOwnChange(change)) return;
      if (!all) {
        for (const id of change.projectIds) if (typeof id === 'string') projects.add(id);
        if (projects.size > MAX_PROJECTS) {
          all = true;
          projects.clear();
        }
      }
      dirty = true;
      queueRefresh();
    });
    stream.addEventListener('session-revoked', () => {
      if (active()) revoke('SESSION_REVOKED');
    });
    // F1: tarif účtu živou synchronizaci už nemá. Přihlášení platí dál; spojení zůstane zavřené,
    // dokud tarif v cache neřekne jinak (načtení tarifu níže).
    stream.addEventListener('plan-required', () => {
      if (!active()) return;
      disconnect();
      void loadPlan().catch(() => {});
    });
    stream.addEventListener('error', () => {
      // Dočasný výpadek EventSource řeší sám. Po odmítnutí HTTP je ale stream uzavřený
      // trvale a neukáže stav odpovědi: ověřit relaci (a F1 tarif), jinak zkusit spojení
      // s odstupem.
      if (!active() || stream.readyState !== EventSource.CLOSED) return;
      const retry = () => {
        if (!active()) return;
        source = null;
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      };
      loadPlan().then(
        () => {
          if (!active()) return;
          if (liveSyncAllowed()) retry();
          else source = null; // 403 PLAN_REQUIRED: čekat na změnu tarifu
        },
        (error) => {
          if (!active()) return;
          if (error.status === 401) revoke(error.code);
          else retry();
        },
      );
    });
  }

  /** F1: živá synchronizace je funkce placeného tarifu; neznámý tarif = zkusit to. */
  function liveSyncAllowed() {
    return cachedPlan(client)?.features.liveSync !== false;
  }

  /** Načte tarif ze serveru do cache (401 = přihlášení neplatí). */
  async function loadPlan() {
    const info = await api.get('/api/auth/plan', { signal: lifetime.signal });
    if (current()) client.setQueryData(keys.plan, info);
  }

  const unsubscribeMutations = client.getMutationCache().subscribe(queueRefresh);
  // F1: změna tarifu v cache (stránka Účet, sonda po odmítnutí, přihlášení) spojení otevře nebo zavře.
  const unsubscribePlan = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const key = event.query.queryKey[0];
    if (key !== 'plan' && key !== 'me') return;
    if (liveSyncAllowed()) connect();
    else disconnect();
  });
  const unsubscribeNetwork = onlineManager.subscribe((online) => {
    if (online) connect();
    else disconnect();
  });
  const stopOnAccountChange = () => {
    if (!current()) stop();
  };
  const unsubscribeAccount = subscribeAccountChange(stopOnAccountChange);
  const unsubscribeLogout = subscribeLogout(stopOnAccountChange);
  connect();
  return stop;
}
