import { expect } from '@playwright/test';

/**
 * TS36: místo pevného čekání na uložení cache (N7) testy čekají na konkrétní záznam v IndexedDB.
 * Cache ukládá `apps/web/src/app/persist.js` s prodlevou (throttle) do databáze `onward`, úložiště
 * `query-cache`, klíč `onward-cache` (`PersistedClient` s `clientState.queries`).
 */

/**
 * Úspěšné dotazy z uložené cache: klíč a data jako text (`Map` a `Set` stavu projektu jako pole).
 * Databázi, která ještě neexistuje, nezaloží: `idb-keyval` by pak v prázdné databázi nevytvořil
 * úložiště a aplikace by cache neuložila.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{ key: unknown[], text: string }[]>}
 */
function readPersistedQueries(page) {
  return page.evaluate(async () => {
    /** @type {IDBDatabase | null} */
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('onward');
      open.onupgradeneeded = () => open.transaction?.abort();
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    if (!db) return [];
    try {
      if (!db.objectStoreNames.contains('query-cache')) return [];
      const stored = await new Promise((resolve, reject) => {
        const get = db.transaction('query-cache').objectStore('query-cache').get('onward-cache');
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      const plain = (_key, value) =>
        value instanceof Map ? [...value.values()] : value instanceof Set ? [...value] : value;
      return (stored?.clientState?.queries ?? [])
        .filter((query) => query.state?.status === 'success')
        .map((query) => ({ key: query.queryKey, text: JSON.stringify(query.state.data, plain) }));
    } finally {
      db.close();
    }
  });
}

/**
 * Počká, až uložená cache obsahuje všechny očekávané dotazy.
 * @param {import('@playwright/test').Page} page
 * @param {{ key: unknown[], text?: string[] }[]} expected `key` = začátek klíče dotazu
 *   (např. `['views', 'today']`), `text` = řetězce, které musí uložená data obsahovat
 * @param {{ timeout?: number }} [options]
 */
export async function expectPersisted(page, expected, { timeout = 10_000 } = {}) {
  const missing = (queries) =>
    expected
      .filter(
        ({ key, text = [] }) =>
          !queries.some(
            (query) =>
              key.every((part, index) => query.key[index] === part) &&
              text.every((needle) => query.text.includes(needle)),
          ),
      )
      .map(({ key, text = [] }) => [JSON.stringify(key), ...text].join(' '));
  await expect
    .poll(async () => missing(await readPersistedQueries(page)), {
      timeout,
      message: 'uložená cache (IndexedDB onward/query-cache) neobsahuje očekávané dotazy',
    })
    .toEqual([]);
}
