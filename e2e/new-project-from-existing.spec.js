import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { login, scanA11y } from './helpers.js';

const column = (page, name) =>
  page.locator('section[data-section-id]').filter({
    has: page.getByRole('heading', { level: 2, name, exact: true }),
  });

async function openNewProject(page, name) {
  await page.getByRole('button', { name: 'Nový projekt' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název projektu').fill(name);
  await dialog.getByText('Podle existujícího projektu', { exact: true }).click();
  await expect(dialog.getByRole('radio', { name: /Podle existujícího projektu/ })).toBeChecked();
  return dialog;
}

test.describe('N22 nový projekt podle existujícího', () => {
  test('takes sections, board and done section, skips archived sections and tasks', async ({
    page,
  }) => {
    await login(page);
    // Zdroj: Kanban s úkolem v Backlogu a archivovaným oddílem „Tento týden“.
    await page.getByRole('button', { name: 'Nový projekt' }).first().click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Název projektu').fill('Zdroj N22');
    await dialog.getByText('Kanban', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Vytvořit projekt' }).click();
    await expect(page.getByRole('heading', { name: 'Zdroj N22', level: 1 })).toBeVisible();
    const field = page.getByLabel('Název nového úkolu v oddílu Backlog');
    if (!(await field.isVisible())) {
      await page.getByRole('button', { name: 'Nový úkol v oddílu Backlog' }).click();
    }
    await field.fill('Nekopírovat');
    await field.press('Enter');
    await expect(page.getByRole('treeitem', { name: /Nekopírovat/ })).toBeVisible();
    await field.press('Escape');
    await page.getByRole('button', { name: 'Akce oddílu Tento týden' }).click();
    await page.getByRole('menuitem', { name: 'Archivovat oddíl' }).click();
    await expect(column(page, 'Tento týden')).toHaveCount(0);

    // Nový projekt: stejné oddíly bez archivovaného, nástěnka, Hotovo pro dokončené, žádné úkoly.
    await page.goto('/');
    dialog = await openNewProject(page, 'Kopie N22');
    await dialog.getByLabel('Zdrojový projekt').selectOption({ label: 'Zdroj N22' });
    const preview = dialog.getByRole('list', { name: /Převezmou se 2 oddíly/ });
    await expect(preview.getByRole('listitem')).toHaveText(['Backlog', 'Hotovo (pro dokončené)']);
    await expect(dialog.getByText(/Rozvržení: nástěnka/)).toBeVisible();
    await scanA11y(page, 'D1 podle projektu');
    await dialog.getByRole('button', { name: 'Vytvořit projekt' }).click();

    await expect(page.getByRole('heading', { name: 'Kopie N22', level: 1 })).toBeVisible();
    await expect(column(page, 'Backlog')).toBeVisible();
    await expect(column(page, 'Hotovo')).toBeVisible();
    await expect(column(page, 'Tento týden')).toHaveCount(0);
    await expect(page.getByRole('treeitem')).toHaveCount(0);

    // Vazba na oddíl pro dokončené míří na nový oddíl: dokončený úkol skončí v „Hotovo“ kopie.
    const add = page.getByLabel('Název nového úkolu v oddílu Backlog');
    if (!(await add.isVisible())) {
      await page.getByRole('button', { name: 'Nový úkol v oddílu Backlog' }).click();
    }
    await add.fill('Hotový úkol');
    await add.press('Enter');
    const card = page.getByRole('treeitem', { name: /Hotový úkol/ });
    await expect(card).toBeVisible();
    await add.press('Escape');
    await card.getByRole('checkbox').click();
    await expect(
      column(page, 'Hotovo').getByRole('treeitem', { name: /Hotový úkol/ }),
    ).toBeVisible();
  });

  test('more than 20 unarchived sections: the limit is explained and nothing is created', async ({
    page,
  }) => {
    await login(page);
    const projectId = randomUUID();
    const post = async (path, data) => {
      const response = await page.request.post(path, { data });
      expect(response.status(), await response.text()).toBe(200);
    };
    await post('/api/projects', {
      id: projectId,
      name: 'Obří zdroj N22',
      sections: Array.from({ length: 20 }, (_, i) => ({
        id: randomUUID(),
        name: `Oddíl ${i + 1}`,
      })),
    });
    await post(`/api/projects/${projectId}/sections`, { id: randomUUID(), name: 'Oddíl 21' });
    await page.goto('/');

    const dialog = await openNewProject(page, 'Kopie obra');
    await dialog.getByLabel('Zdrojový projekt').selectOption({ label: 'Obří zdroj N22' });
    const problem = dialog.getByRole('alert');
    await expect(problem).toContainText('21 nearchivovaných oddílů');
    await expect(problem).toContainText('nejvýše 20');
    await expect(dialog.getByRole('list', { name: /Převez/ })).toHaveCount(0);
    const submit = dialog.getByRole('button', { name: 'Vytvořit projekt' });
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveAccessibleDescription(/nejvýše 20/);
    await scanA11y(page, 'D1 limit oddílů');

    await dialog.getByLabel('Název projektu').press('Enter');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kopie obra', level: 1 })).toHaveCount(0);
  });
});
