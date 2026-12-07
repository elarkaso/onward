import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';
import { expectPersisted } from './persisted-cache.js';

test.describe.configure({ mode: 'serial' });

/** Přidá úkoly přes řádek „Přidat úkol“ v právě otevřeném projektu. */
async function addTasks(page, titles) {
  const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  if (!(await field.isVisible())) {
    await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  }
  for (const title of titles) {
    await field.fill(title);
    await field.press('Enter');
    await expect(page.getByRole('treeitem', { name: title })).toBeVisible();
  }
  await field.press('Escape');
}

test.describe('N6 koš', () => {
  test('deleted task waits in the trash and comes back after other changes; undo of restore works', async ({
    page,
  }) => {
    await login(page);
    await createProject(page, 'Úklid');
    await addTasks(page, ['Smazat mě', 'Zůstanu']);

    await page.getByRole('treeitem', { name: 'Smazat mě' }).focus();
    await page.keyboard.press('Delete');
    await expect(toast(page)).toContainText('Úkol smazán');
    // Jiná změna: „Zpět“ smazání už nejde, koš ano.
    await page.getByRole('checkbox', { name: 'Dokončit: Zůstanu' }).click();
    await expect(toast(page)).toContainText('Dokončeno');

    await page.getByRole('link', { name: /^Koš( \d+)?$/ }).click();
    await expect(page.getByRole('heading', { name: 'Koš', level: 1 })).toBeVisible();
    const item = page.getByRole('listitem').filter({ hasText: 'Smazat mě' });
    await expect(item).toContainText('Úkol · Úklid › Úkoly');
    await expect(item).toContainText('trvale se smaže za 30 dní');
    await scanA11y(page, 'Koš');

    await page.getByRole('button', { name: 'Obnovit: Smazat mě' }).click();
    await expect(toast(page)).toContainText('Obnoveno: Smazat mě');
    await expect(item).toHaveCount(0);

    await page.getByRole('link', { name: /Úklid/ }).first().click();
    await expect(page.getByRole('treeitem', { name: 'Smazat mě' })).toBeVisible();

    // „Zpět“ obnovení: úkol znovu zmizí a vrátí se do koše.
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('treeitem', { name: 'Smazat mě' })).toHaveCount(0);
    await page.getByRole('link', { name: /^Koš( \d+)?$/ }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Smazat mě' })).toBeVisible();
  });

  test('permanent delete needs confirmation and empties the trash', async ({ page }) => {
    await login(page);
    await page.getByRole('link', { name: /^Koš( \d+)?$/ }).click();
    await page.getByRole('button', { name: 'Vysypat koš' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: 'Zrušit' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Vysypat koš' }).click();
    await expect(page.getByRole('heading', { name: 'Koš je prázdný' })).toBeVisible();
  });
});

test.describe('N7 offline / PWA', () => {
  test('is installable: manifest with icons', async ({ request }) => {
    const res = await request.get('http://localhost:5175/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const manifest = await res.json();
    expect(manifest).toMatchObject({ name: 'Onward', display: 'standalone', start_url: '/' });
    expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512', '512x512']);
  });

  test('opens without network, keeps offline changes across reload and sends them after reconnecting @pwa', async ({
    page,
    context,
  }) => {
    await login(page);
    await createProject(page, 'Offline projekt');
    const projectUrl = page.url();
    const projectId = projectUrl.split('/p/')[1];

    // Service worker převezme stránku po prvním obnovení; cache se ukládá s prodlevou (N7).
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect(page.getByRole('heading', { name: 'Offline projekt', level: 1 })).toBeVisible();
    await expectPersisted(page, [
      { key: ['me'] },
      { key: ['project', projectId], text: ['Offline projekt'] },
    ]);

    await context.setOffline(true);
    await page.reload(); // aplikaci obslouží service worker, data IndexedDB
    await expect(page.getByRole('heading', { name: 'Offline projekt', level: 1 })).toBeVisible();
    const banner = page.getByRole('status').filter({ hasText: 'Jste offline' });
    await expect(banner).toBeVisible();

    await addTasks(page, ['Napsáno offline']);
    await expect(banner).toContainText('1 změna čeká v tomto zařízení');

    // Banner se ukáže až po potvrzeném zápisu do fronty (TS41): obnovit lze hned, bez čekání.
    await page.reload(); // stále offline: změna i fronta přežily zavření stránky
    await expect(page.getByRole('treeitem', { name: 'Napsáno offline' })).toBeVisible();
    await expect(banner).toContainText('1 změna čeká');

    await context.setOffline(false);
    await expect(page.getByRole('status').filter({ hasText: 'Jste offline' })).toHaveCount(0);
    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/projects/${projectId}`);
        return (await res.json()).tasks.map((t) => t.title);
      })
      .toEqual(['Napsáno offline']);
  });

  test('two offline tabs keep their changes independently, also through a reload, and both are sent after reconnecting @pwa', async ({
    page,
    context,
  }) => {
    await login(page);
    await createProject(page, 'Dvě karty');
    const projectUrl = page.url();
    const projectId = projectUrl.split('/p/')[1];
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect(page.getByRole('heading', { name: 'Dvě karty', level: 1 })).toBeVisible();
    await expectPersisted(page, [
      { key: ['me'] },
      { key: ['project', projectId], text: ['Dvě karty'] },
    ]);

    const other = await context.newPage();
    await other.goto(projectUrl);
    await other.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    await expect(other.getByRole('heading', { name: 'Dvě karty', level: 1 })).toBeVisible();
    await context.setOffline(true);

    await addTasks(page, ['Z první karty']);
    await addTasks(other, ['Z druhé karty']);
    await expect(
      page.getByRole('status').filter({ hasText: '1 změna čeká v tomto zařízení' }),
    ).toBeVisible();
    await expect(
      other.getByRole('status').filter({ hasText: '1 změna čeká v tomto zařízení' }),
    ).toBeVisible();

    // Obnovení hned po potvrzení: každá karta má svou změnu, druhá ji nepřepsala.
    await other.reload();
    await expect(other.getByRole('treeitem', { name: 'Z druhé karty' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('treeitem', { name: 'Z první karty' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: '1 změna čeká' })).toBeVisible();

    await context.setOffline(false);
    await expect
      .poll(async () => {
        const res = await page.request.get(`/api/projects/${projectId}`);
        return (await res.json()).tasks.map((t) => t.title).sort();
      })
      .toEqual(['Z druhé karty', 'Z první karty']);
    await other.close();
  });
});
