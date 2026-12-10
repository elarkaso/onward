import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

/** Databáze se mezi testy nemaže: štítky mají vlastní příponu, aby je stránky ukázaly samotné. */
const token =
  Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .slice(0, 6) || 'xyz';
const shop = `nákup${token}`;
const home = `doma${token}`;
const store = `obchod${token}`;

test('labels: quick add, detail editor, label view, search filter, palette, rename with undo', async ({
  page,
}) => {
  await login(page);
  await createProject(page, `Štítky ${token}`);

  // Rychlé zadání: @štítek kdekoli v názvu, nápověda ho ukáže, řádek má chip.
  const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  if (!(await field.isVisible())) {
    await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  }
  await field.fill(`Koupit @${shop.toUpperCase()} mléko`);
  const hint = page.getByText('Rozpoznáno:').locator('xpath=ancestor::*[@aria-live="polite"][1]');
  await expect(hint).toContainText(`${shop} (štítek)`);
  await field.press('Enter');
  await field.fill('Vynést koš');
  await field.press('Enter');
  await field.press('Escape');

  const row = page.getByRole('treeitem', { name: /Koupit mléko/ });
  await expect(row.getByRole('link', { name: new RegExp(shop) })).toBeVisible();

  // Detail: přidání štítku, neplatný štítek hlášku.
  await page
    .getByRole('treeitem', { name: /Vynést koš/ })
    .getByText('Vynést koš')
    .click();
  const detail = page.getByRole('complementary', { name: 'Detail úkolu' });
  const input = detail.getByRole('combobox', { name: 'Přidat štítek' });
  await input.fill('dvě slova');
  await input.press('Enter');
  await expect(detail.getByRole('alert')).toContainText('jedno slovo');
  await input.fill(home);
  await input.press('Enter');
  await expect(detail.getByRole('button', { name: `Odebrat štítek ${home}` })).toBeVisible();
  await input.fill(shop);
  await input.press('Enter');
  await scanA11y(page, 'task detail with labels');
  await detail.getByRole('button', { name: `Odebrat štítek ${home}` }).click();
  await expect(detail.getByRole('button', { name: `Odebrat štítek ${home}` })).toHaveCount(0);

  // Pohled štítku: oba úkoly napříč projekty.
  await row.getByRole('link', { name: new RegExp(shop) }).click();
  await expect(page.getByRole('heading', { name: `Štítek: ${shop}`, level: 1 })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByText('Koupit mléko', { exact: true })).toBeVisible();
  await expect(main.getByText('Vynést koš', { exact: true })).toBeVisible();
  await scanA11y(page, 'label view');

  // Hledání jen s filtrem štítku (bez textu).
  await page.goto(`/hledat?label=${encodeURIComponent(shop)}`);
  const filters = page.getByRole('group', { name: 'Filtry hledání' });
  await expect(filters.getByLabel('Štítek')).toHaveValue(shop);
  await expect(page.getByRole('status').filter({ hasText: /Nalezen/ })).toHaveText(/Nalezen.* 2 /);
  await filters.getByLabel('Priorita').selectOption('high');
  await expect(page.getByText('Nic nenalezeno')).toBeVisible();
  await expect(page).toHaveURL(/priority=high/);

  // Paleta Ctrl+K: štítek jako cíl navigace.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta příkazů' });
  await palette.getByRole('combobox').fill(shop);
  await palette.getByRole('option', { name: `Štítek: ${shop}` }).click();
  await expect(page.getByRole('heading', { name: `Štítek: ${shop}`, level: 1 })).toBeVisible();

  // Stránka Štítky: přejmenování napříč projekty se „Zpět“.
  await page.goto('/stitky');
  await expect(page.getByRole('heading', { name: 'Štítky', level: 1 })).toBeVisible();
  await scanA11y(page, 'labels page');
  await page.getByRole('button', { name: `Přejmenovat štítek ${shop}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nový název štítku').fill(store);
  await dialog.getByRole('button', { name: 'Přejmenovat' }).click();
  await expect(toast(page)).toContainText(`„${store}“`);
  await expect(page.getByRole('link', { name: new RegExp(store) })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(shop) })).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(page.getByRole('link', { name: new RegExp(shop) })).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(store) })).toHaveCount(0);
});
