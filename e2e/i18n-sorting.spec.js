import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

test.describe('N8 angličtina', () => {
  test('switching to English translates the app, sets <html lang> and survives reload', async ({
    page,
  }) => {
    await login(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await page.getByRole('button', { name: 'Vzhled a zkratky' }).click();
    const dialog = page.getByRole('dialog', { name: 'Vzhled a klávesové zkratky' });
    await dialog.getByText('English', { exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Appearance and keyboard shortcuts' }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await scanA11y(page, 'D4 en');
    await page.keyboard.press('Escape');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /All projects/ })).toBeVisible();

    // Nový projekt dostane výchozí oddíl v jazyce uživatele.
    await page.getByRole('button', { name: 'New project' }).first().click();
    await page.getByRole('dialog').getByLabel('Project name').fill('Trip EN');
    await page.getByRole('dialog').getByLabel('Project name').press('Enter');
    await expect(page.getByRole('heading', { name: 'Trip EN', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tasks', level: 2 })).toBeVisible();
    await scanA11y(page, 'S2 en');
  });
});

test.describe('N9 řazení a skrytí dokončených', () => {
  test('sorts by due date / priority, blocks manual reordering and hides completed', async ({
    page,
  }) => {
    await login(page);
    await createProject(page, 'Řazení');
    const projectId = page.url().split('/p/')[1].split('/')[0];
    const { sections } = await (await page.request.get(`/api/projects/${projectId}`)).json();
    const sectionId = sections[0]._id;
    const seed = [
      ['Bez termínu', { priority: 'high' }],
      ['Pozdě', { due: '2099-12-20' }],
      ['Brzy', { due: '2099-01-05', priority: 'low' }],
      ['Hotový', {}],
    ];
    for (const [title, fields] of seed) {
      const res = await page.request.post('/api/tasks', {
        data: { id: crypto.randomUUID(), sectionId, parentId: null, title, ...fields },
      });
      expect(res.ok()).toBe(true);
    }
    await page.reload();
    const tree = page.getByRole('tree', { name: 'Úkoly' });
    await page.getByRole('checkbox', { name: /Hotový/ }).click();
    await expect(page.getByRole('button', { name: /Dokončené \(1\)/ })).toBeVisible();

    const order = async () =>
      (await tree.getByRole('treeitem').allInnerTexts()).map((text) => text.split('\n')[0].trim());
    // dokončený úkol chvíli „dohasíná“ na místě, pak odpluje do skupiny
    await expect.poll(order).toEqual(['Bez termínu', 'Pozdě', 'Brzy']);

    await page.getByRole('button', { name: /Zobrazení projektu/ }).click();
    await page.getByRole('menuitemradio', { name: /Podle termínu/ }).click();
    await expect.poll(order).toEqual(['Brzy', 'Pozdě', 'Bez termínu']);
    await expect(page.getByRole('button', { name: /Zobrazení projektu/ })).toHaveText(
      'Podle termínu',
    );

    // Ruční pořadí při řazení nejde měnit; aplikace řekne proč.
    await tree.getByRole('treeitem').first().focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(toast(page)).toContainText('Pořadí jde měnit jen při ručním řazení');
    expect(await order()).toEqual(['Brzy', 'Pozdě', 'Bez termínu']);

    await page.getByRole('button', { name: /Zobrazení projektu/ }).click();
    await page.getByRole('menuitemradio', { name: /Podle priority/ }).click();
    await expect.poll(order).toEqual(['Bez termínu', 'Brzy', 'Pozdě']);

    await page.getByRole('button', { name: /Zobrazení projektu/ }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Skrýt dokončené' }).click();
    await scanA11y(page, 'N9 menu');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Dokončené/ })).toHaveCount(0);
    await expect(page.getByText('1 dokončený úkol je skrytý')).toBeVisible();

    // Volba patří projektu a zařízení: po obnovení stránky platí dál.
    await page.reload();
    await expect.poll(order).toEqual(['Bez termínu', 'Brzy', 'Pozdě']);
    await expect(page.getByText('1 dokončený úkol je skrytý')).toBeVisible();
    await scanA11y(page, 'S2 sorted');
  });
});
