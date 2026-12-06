import { expect, test } from '@playwright/test';
import { createProject, login } from './helpers.js';

test('TS33: a persisted command survives HTTP failure, reload and a lost commit response', async ({
  page,
}) => {
  await login(page);
  await createProject(page, 'Opakování změny');
  const path = `/api${new URL(page.url()).pathname.replace('/p/', '/projects/')}`;
  await expect.poll(async () => (await page.request.get(path)).status()).toBe(200);
  const before = (await (await page.request.get(path)).json()).project.rev;
  const commandKeys = [];
  let originalOpId;
  await page.route('**/api/tasks', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    commandKeys.push(route.request().headers()['idempotency-key']);
    if (commandKeys.length === 1) {
      await route.fulfill({ status: 503, headers: { 'Retry-After': '4' } });
    } else if (commandKeys.length === 2) {
      // Stejná relace a stejný příkaz, ale odpověď z API nevrátíme stránce.
      const committed = await page.request.post('/api/tasks', {
        data: route.request().postDataJSON(),
        headers: { 'idempotency-key': commandKeys[1] },
      });
      expect(committed.status(), await committed.text()).toBe(200);
      originalOpId = (await committed.json()).opId;
      await route.abort();
    } else {
      await route.continue();
    }
  });
  const input = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  if (!(await input.isVisible())) {
    await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  }
  await input.fill('Odeslat právě jednou');
  await input.press('Enter');
  const task = page.getByRole('treeitem', { name: 'Odeslat právě jednou' });
  await expect(task).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const db = indexedDB.open('onward');
            db.onerror = () => reject(db.error);
            db.onsuccess = () => {
              const connection = db.result;
              const req = connection
                .transaction('query-cache')
                .objectStore('query-cache')
                .get('onward-cache');
              req.onerror = () => {
                connection.close();
                reject(req.error);
              };
              req.onsuccess = () => {
                connection.close();
                resolve(
                  req.result?.clientState.mutations.some(
                    ({ state }) =>
                      state.variables?.input?.title === 'Odeslat právě jednou' &&
                      state.status === 'pending' &&
                      state.failureCount === 1 &&
                      !state.isPaused,
                  ),
                );
              };
            };
          }),
      ),
    )
    .toBe(true);
  const replay = page.waitForResponse(
    (response) => response.url().endsWith('/api/tasks') && response.status() === 200,
  );
  await page.reload();
  expect(await (await replay).json()).toMatchObject({ replayed: true, opId: originalOpId });
  await expect(task).toBeVisible();
  await expect.poll(() => commandKeys.length, { timeout: 10_000 }).toBe(3);
  expect(new Set(commandKeys).size).toBe(1);
  expect(commandKeys[0]).toMatch(/^\d{13}:/);
  const after = await (await page.request.get(path)).json();
  expect(after.project.rev).toBe(before + 1);
  expect(after.tasks.map((t) => t.title)).toEqual(['Odeslat právě jednou']);
  expect(originalOpId).toBeTruthy();
  await page.keyboard.press('Control+z');
  await expect(task).toHaveCount(0);
});
