import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

test('recurring task: quick add, badge, completing moves the due date (with undo), detail editor', async ({
  page,
}) => {
  await login(page);
  await createProject(page, 'Opakování');

  // Rychlé zadání: pravidlo se rozpozná, nápověda ho ukáže a úkol dostane první termín.
  const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  if (!(await field.isVisible())) {
    await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  }
  await field.fill('Vynést koš každý pátek');
  const hint = page.getByText('Rozpoznáno:').locator('xpath=ancestor::*[@aria-live="polite"][1]');
  await expect(hint).toContainText('Každý týden v pá');
  await field.press('Enter');
  await field.press('Escape');

  const row = page.getByRole('treeitem', { name: /Vynést koš/ });
  await expect(row).toBeVisible();
  await expect(row).toHaveAccessibleName(/Každý týden v pá/); // štítek opakování
  await expect(row.getByText('Vynést koš', { exact: true })).toBeVisible();
  const before = await row.innerText();

  // Dokončení výskytu: úkol zůstane otevřený, termín se posune, toast řekne kam.
  await row.getByRole('checkbox').click();
  await expect(toast(page)).toContainText(/Další termín: pá \d{1,2}\. \d{1,2}\./);
  await expect(row.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  await expect(row).not.toContainText('Dokončené');
  await expect.poll(() => row.innerText()).not.toBe(before);

  // Zpět vrátí původní termín.
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect.poll(() => row.innerText()).toBe(before);

  // Detail: editor opakování.
  await row.getByText('Vynést koš', { exact: true }).click();
  const detail = page.getByRole('complementary', { name: 'Detail úkolu' });
  const repeat = detail.getByRole('group', { name: 'Opakování' });
  await expect(repeat.getByRole('button', { name: 'Týdně', pressed: true })).toBeVisible();
  await expect(detail.getByRole('button', { name: 'pátek', pressed: true })).toBeVisible();
  await scanA11y(page, 'task detail with repeat editor');

  // Pondělí + pátek, počítat od dokončení.
  await detail.getByRole('button', { name: 'pondělí' }).click();
  await expect(detail.getByText('Každý týden v po a pá')).toBeVisible();
  await detail.getByRole('button', { name: 'Od dokončení' }).click();
  await expect(detail.getByText('Každý týden v po a pá od dokončení')).toBeVisible();
  await expect(row).toHaveAccessibleName(/Každý týden v po a pá od dokončení/);

  // Denně každé 2 dny.
  await repeat.getByRole('button', { name: 'Denně' }).click();
  await expect(repeat.getByRole('button', { name: 'Denně', pressed: true })).toBeVisible();
  const interval = detail.getByRole('spinbutton');
  await interval.fill('2');
  await interval.press('Enter');
  await expect(row).toHaveAccessibleName(/Každé 2 dny od dokončení/);
  await scanA11y(page, 'task detail with daily repeat');

  // Zrušení: štítek zmizí, termín zůstane.
  await repeat.getByRole('button', { name: 'Žádné' }).click();
  await expect(detail.getByText('Neopakuje se')).toBeVisible();
  await expect(row).not.toHaveAccessibleName(/Každé/);
  await expect(detail.locator('#detail-due')).not.toHaveValue('');

  // Úkol bez termínu: opakování nastaví i dnešní termín.
  await detail.getByRole('button', { name: 'Odstranit termín' }).click();
  await expect(detail.locator('#detail-due')).toHaveValue('');
  await repeat.getByRole('button', { name: 'Měsíčně' }).click();
  await expect(detail.locator('#detail-due')).not.toHaveValue('');
  await expect(row).toHaveAccessibleName(/Každý měsíc \d{1,2}\./);
});
