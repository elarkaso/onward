import { expect, test } from '@playwright/test';
import { login } from './helpers.js';
import { expectPersisted } from './persisted-cache.js';

test.describe.configure({ mode: 'serial' });

/** Dnešní datum v časovém pásmu testů (Europe/Prague) ± dny, `YYYY-MM-DD`. */
function day(offset = 0, from = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(
    new Date(from + offset * 86_400_000),
  );
}

/** Projekt s úkoly `[název, termín]` přes API; vrací id projektu. */
async function seedProject(page, name, tasks) {
  const projectId = crypto.randomUUID();
  const sectionId = crypto.randomUUID();
  await page.request.post('/api/projects', { data: { id: projectId, sectionId, name } });
  for (const [title, due] of tasks) {
    const res = await page.request.post('/api/tasks', {
      data: { id: crypto.randomUUID(), sectionId, parentId: null, title, due },
    });
    expect(res.ok()).toBe(true);
  }
  return projectId;
}

/**
 * Projekt se uloží do zařízení, až když ho uživatel otevře (příkazy z pohledů potřebují jeho stav);
 * potom se otevře „Dnes“, stránka se obnoví, aby ji převzal service worker. Před obnovením i před
 * odpojením musí být projekt i pohled „Dnes“ uložené v IndexedDB.
 */
async function prepareOffline(page, projectId, projectName) {
  const saved = [
    { key: ['me'] },
    { key: ['project', projectId], text: [projectName] },
    { key: ['views', 'today'], text: [projectName] },
  ];
  await page.goto(`/p/${projectId}`);
  await expect(page.getByRole('heading', { name: projectName, level: 1 })).toBeVisible();
  await page.locator('a[href="/dnes"]').click();
  await expect(page.getByRole('heading', { name: 'Dnes', level: 1 })).toBeVisible();
  await expectPersisted(page, saved);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
  await expect(page.getByRole('heading', { name: 'Dnes', level: 1 })).toBeVisible();
  await expectPersisted(page, saved);
}

const offlineBanner = (page) => page.getByRole('status').filter({ hasText: 'Jste offline' });
const todayBadge = (page) => page.locator('a[href="/dnes"]').locator('[class*="count"]');

test.describe('TS53, TS54: Today without network @pwa', () => {
  test('completing from Today offline survives a reload and is sent after reconnecting @pwa', async ({
    page,
    context,
  }) => {
    await login(page);
    const projectId = await seedProject(page, 'Dnes bez sítě', [
      ['Offline dokončit', day(-1)],
      ['Offline zůstane', day(0)],
    ]);
    await prepareOffline(page, projectId, 'Dnes bez sítě');
    await expect(page.getByRole('link', { name: 'Offline dokončit' })).toBeVisible();
    const before = Number(await todayBadge(page).textContent());

    await context.setOffline(true);
    await page.reload(); // aplikaci obslouží service worker, data IndexedDB
    await expect(page.getByRole('link', { name: 'Offline dokončit' })).toBeVisible();
    await expect(offlineBanner(page)).toBeVisible();

    await page.getByRole('checkbox', { name: 'Dokončit: Offline dokončit' }).click();
    await expect(
      page.getByRole('checkbox', { name: 'Znovu otevřít: Offline dokončit' }),
    ).toBeChecked();
    await expect(offlineBanner(page)).toContainText('1 změna čeká v tomto zařízení');
    // Počet „Dnes“ v navigaci o dokončený úkol klesl hned.
    await expect(todayBadge(page)).toHaveText(String(before - 1));

    // Obnovení stránky offline: změna je pořád vidět a čeká ve frontě.
    await page.reload();
    await expect(
      page.getByRole('checkbox', { name: 'Znovu otevřít: Offline dokončit' }),
    ).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: 'Dokončit: Offline zůstane' }),
    ).not.toBeChecked();
    await expect(offlineBanner(page)).toContainText('1 změna čeká');
    await expect(todayBadge(page)).toHaveText(String(before - 1));

    await context.setOffline(false);
    await expect(offlineBanner(page)).toHaveCount(0);
    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/projects/${projectId}`);
        const tasks = (await res.json()).tasks;
        return tasks.map((t) => [t.title, t.done]).sort();
      })
      .toEqual([
        ['Offline dokončit', true],
        ['Offline zůstane', false],
      ]);
    // Po odeslání pohled odpovídá serveru: dokončený úkol z „Dnes“ zmizel.
    await expect(page.getByRole('link', { name: 'Offline dokončit' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Offline zůstane' })).toBeVisible();
  });

  test('a project that was never opened on this device cannot be changed offline and says so @pwa', async ({
    page,
    context,
  }) => {
    await login(page);
    await seedProject(page, 'Nikdy neotevřen', [['Nešlo by dokončit', day(0)]]);
    await page.locator('a[href="/dnes"]').click();
    await expect(page.getByRole('link', { name: 'Nešlo by dokončit' })).toBeVisible();
    const saved = [{ key: ['me'] }, { key: ['views', 'today'], text: ['Nešlo by dokončit'] }];
    await expectPersisted(page, saved);
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect(page.getByRole('link', { name: 'Nešlo by dokončit' })).toBeVisible();
    await expectPersisted(page, saved);

    await context.setOffline(true);
    await page.reload();
    await page.getByRole('checkbox', { name: 'Dokončit: Nešlo by dokončit' }).click();
    await expect(page.getByRole('status', { name: 'Oznámení' })).toContainText(
      'projekt zatím není uložený v tomto zařízení',
    );
    await expect(
      page.getByRole('checkbox', { name: 'Dokončit: Nešlo by dokončit' }),
    ).not.toBeChecked();
    await expect(offlineBanner(page)).not.toContainText('čeká v tomto zařízení');
    await context.setOffline(false);
  });

  test('after the day changes offline Today still shows the saved tasks, adjusted for the new date @pwa', async ({
    page,
    context,
  }) => {
    await login(page);
    const projectId = await seedProject(page, 'Půlnoc bez sítě', [
      ['Půlnoc včerejší', day(-1)],
      ['Půlnoc dnešní', day(0)],
      ['Půlnoc zítřejší', day(1)],
    ]);
    await prepareOffline(page, projectId, 'Půlnoc bez sítě');
    await expect(page.getByRole('link', { name: 'Půlnoc dnešní' })).toBeVisible();

    await context.setOffline(true);
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.reload();
    await expect(page.getByRole('link', { name: 'Půlnoc dnešní' })).toBeVisible();
    await expect(page.getByRole('region', { name: /^Dnes/ })).toContainText('Půlnoc dnešní');

    // Půlnoc: o den dál. Klíč nového dne nemá v cache nic, přesto se ukáží uložené úkoly.
    await page.clock.fastForward('24:00:00');
    const overdue = page.getByRole('region', { name: /Po termínu/ });
    await expect(overdue).toContainText('Půlnoc včerejší');
    await expect(overdue).toContainText('Půlnoc dnešní'); // včerejšek je teď po termínu
    await expect(page.getByText('uložené v tomto zařízení')).toBeVisible();
    await expect(offlineBanner(page)).toBeVisible();

    // Online: pohled se načte pro nový den (datum v požadavku) a označení uložených dat zmizí.
    const request = page.waitForRequest(
      (req) => req.url().includes('/api/views/today') && req.url().includes(`today=${day(1, now)}`),
    );
    await context.setOffline(false);
    await request;
    await expect(page.getByText('uložené v tomto zařízení')).toHaveCount(0);
  });
});
