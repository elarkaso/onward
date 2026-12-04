import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y } from './helpers.js';

test('quick add: "zítra !!" in the add row sets due date and priority', async ({ page }) => {
  await login(page);
  await createProject(page, 'Rychlé zadání');

  const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  if (!(await field.isVisible())) {
    await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  }
  await field.fill('Zavolat elektrikáři zítra !!');

  // Nápověda ukáže, co se rozpoznalo, a je navázaná na pole.
  const hint = page.getByText('Rozpoznáno:').locator('xpath=ancestor::*[@aria-live="polite"][1]');
  await expect(hint).toContainText('Zítra');
  await expect(hint).toContainText('Střední');
  await expect(hint.getByRole('button', { name: 'Ponechat v názvu' })).toBeVisible();
  await expect(field).toHaveAttribute('aria-describedby', (await hint.getAttribute('id')) ?? '');
  await scanA11y(page, 'quick add hint');

  await field.press('Enter');
  const row = page.getByRole('treeitem', { name: /Zavolat elektrikáři/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('Zítra');
  await expect(row).toContainText('Střední');
  await expect(row).not.toContainText('!!!');
  await expect(row.getByText('Zavolat elektrikáři', { exact: true })).toBeVisible();
  await expect(page.getByText('Rozpoznáno:')).toHaveCount(0);

  // „Ponechat v názvu“: text zůstane v názvu a termín ani priorita se nenastaví.
  await field.fill('Koupit mléko pozítří !');
  await page.getByRole('button', { name: 'Ponechat v názvu' }).click();
  await expect(field).toBeFocused();
  await field.press('Enter');
  await expect(page.getByRole('treeitem', { name: /Koupit mléko pozítří !/ })).toBeVisible();
  await field.press('Escape');
});
