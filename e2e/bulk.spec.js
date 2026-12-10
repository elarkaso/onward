import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

/** Přidá úkoly do prvního oddílu řádkem „Přidat úkol“. */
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

const row = (page, title) => page.getByRole('treeitem', { name: new RegExp(`^${title}`) });
const selected = (page) => page.locator('[role="treeitem"][aria-selected="true"]');
const bar = (page) => page.getByRole('toolbar', { name: 'Hromadné akce' });

test('F4: výběr jen klávesnicí, hromadná priorita a dokončení, „Zpět“ celé skupiny', async ({
  page,
}) => {
  await login(page);
  await createProject(page, 'Hromadně');
  await addTasks(page, ['Alfa', 'Beta', 'Gama', 'Delta']);

  await row(page, 'Alfa').focus();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(selected(page)).toHaveCount(3);
  await expect(page.getByRole('tree', { name: 'Úkoly' })).toHaveAttribute(
    'aria-multiselectable',
    'true',
  );
  // Oznámení pro čtečky (vedle textu v liště).
  await expect(page.locator('p.sr-only[role="status"]')).toHaveText('Vybráno: 3 úkoly');
  await expect(bar(page)).toBeVisible();
  await scanA11y(page, 'S2 with selection bar');

  await page.keyboard.press('2');
  await expect(toast(page)).toContainText('Priorita: Střední (3 úkoly)');
  await expect(row(page, 'Gama')).toHaveAccessibleName(/Střední/);
  await expect(row(page, 'Delta')).not.toHaveAccessibleName(/Střední/);

  await page.keyboard.press('x');
  await expect(toast(page)).toContainText('Dokončeno: 3 úkoly');
  await expect(page.getByRole('tree', { name: 'Úkoly' }).getByRole('treeitem')).toHaveCount(1);
  await expect(selected(page)).toHaveCount(0);

  // Jedno „Zpět“ vrátí všechny tři.
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(page.getByRole('tree', { name: 'Úkoly' }).getByRole('treeitem')).toHaveCount(4);
});

test('F4: myš (Ctrl / Shift + klik), přesun dialogem a smazání do koše jako jedna položka', async ({
  page,
}) => {
  await login(page);
  await createProject(page, 'Hromadně myší');
  await addTasks(page, ['Jedna', 'Dvě', 'Tři', 'Čtyři']);
  await page.getByRole('button', { name: 'Přidat oddíl' }).first().click();
  await page.getByLabel('Název nového oddílu').fill('Později');
  await page.getByLabel('Název nového oddílu').press('Enter');
  await page.getByLabel('Název nového oddílu').press('Escape');

  await row(page, 'Dvě')
    .getByText('Dvě')
    .click({ modifiers: ['ControlOrMeta'] });
  await row(page, 'Čtyři')
    .getByText('Čtyři')
    .click({ modifiers: ['Shift'] });
  await expect(selected(page)).toHaveCount(3);
  await expect(page).not.toHaveURL(/\/u\//);

  await bar(page).getByRole('button', { name: 'Přesunout…' }).click();
  await page.getByRole('dialog').getByRole('option', { name: 'Později' }).click();
  await expect(toast(page)).toContainText('Přesunuto do Později: 3 úkoly');
  const later = page.locator('section', { has: page.getByRole('heading', { name: 'Později' }) });
  await expect(later.getByRole('treeitem')).toHaveText([/^Dvě/, /^Tři/, /^Čtyři/]);

  await row(page, 'Dvě')
    .getByText('Dvě')
    .click({ modifiers: ['ControlOrMeta'] });
  await row(page, 'Tři')
    .getByText('Tři')
    .click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Delete');
  await expect(toast(page)).toContainText('Smazáno: 2 úkoly');
  await expect(row(page, 'Dvě')).toHaveCount(0);

  await page.getByRole('link', { name: /^Koš/ }).click();
  const item = page.getByRole('listitem').filter({ hasText: 'Dvě a 1 další úkol' });
  await expect(item).toContainText('Úkoly · Hromadně myší › Později · 2 úkoly');
  await item.getByRole('button', { name: 'Obnovit: Dvě a 1 další úkol' }).click();
  await expect(toast(page)).toContainText('Obnoveno: Dvě a 1 další úkol');
});

test('F4: offline se hromadné dokončení odešle po připojení jedním požadavkem', async ({
  page,
  context,
}) => {
  await login(page);
  await createProject(page, 'Hromadně offline');
  await addTasks(page, ['První', 'Druhý', 'Třetí']);
  const bulkRequests = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/tasks/bulk/')) bulkRequests.push(request.postDataJSON());
  });

  await context.setOffline(true);
  await row(page, 'První').focus();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('x');
  await expect(page.getByRole('tree', { name: 'Úkoly' })).toHaveCount(0);

  await context.setOffline(false);
  await expect.poll(() => bulkRequests.length).toBe(1);
  expect(bulkRequests[0].ids).toHaveLength(3);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dokončené (3)' })).toBeVisible();
});

test('F4 mobil: režim výběru klepnutím a hromadné dokončení @mobile', async ({ page }) => {
  await login(page);
  await page.locator('button[aria-label="Nový projekt"]:visible').click();
  await page.getByRole('dialog').getByLabel('Název projektu').fill('Výběr na mobilu');
  await page.getByRole('dialog').getByLabel('Název projektu').press('Enter');
  await expect(page.getByRole('heading', { name: 'Výběr na mobilu', level: 1 })).toBeVisible();
  for (const title of ['Mléko', 'Chléb', 'Máslo']) {
    await page.locator('button[aria-label="Přidat úkol"]:visible').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Název úkolu').fill(title);
    await sheet.getByLabel('Název úkolu').press('Enter');
    await page.keyboard.press('Escape');
    await expect(row(page, title)).toBeVisible();
  }

  await page.getByRole('button', { name: 'Akce projektu' }).click();
  await page.getByRole('menuitem', { name: 'Vybrat úkoly' }).click();
  await expect(page.getByText('Klepnutím na úkoly je vyberete.')).toBeVisible();
  await row(page, 'Mléko').getByText('Mléko').tap();
  await row(page, 'Máslo').getByText('Máslo').tap();
  await expect(selected(page)).toHaveCount(2);
  await expect(page).not.toHaveURL(/\/u\//);
  await scanA11y(page, 'mobile selection mode');

  await bar(page).getByRole('button', { name: 'Dokončit' }).tap();
  await expect(toast(page)).toContainText('Dokončeno: 2 úkoly');
  await expect(row(page, 'Chléb')).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});
