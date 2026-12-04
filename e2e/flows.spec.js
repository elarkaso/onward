import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { E2E_USER } from './global-setup.js';

/** Přihlásí testovací účet. */
async function login(page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(E2E_USER.email);
  await page.getByLabel('Heslo').fill(E2E_USER.password);
  await page.getByLabel('Heslo').press('Enter');
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
}

/** Založí projekt přes D1 a počká na S2. */
async function createProject(page, name) {
  await page.getByRole('button', { name: 'Nový projekt' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název projektu').fill(name);
  await dialog.getByLabel('Název projektu').press('Enter');
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** Přidá úkoly do oddílu řádkem „Přidat úkol“ (pole zůstává otevřené). */
async function addTasks(page, sectionName, titles) {
  const field = page.getByLabel(`Název nového úkolu v oddílu ${sectionName}`);
  // Po založení projektu je pole už otevřené (fokus na „Přidat úkol“), jinak ho otevřeme.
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

const toast = (page) => page.getByRole('status', { name: 'Oznámení' });

/** Obnoví stránku: přežije jen to, co API opravdu uložilo do databáze. */
async function reloadAndExpectRow(page, title, visible = true) {
  await page.reload();
  const row = page.getByRole('treeitem', { name: title });
  if (visible) await expect(row).toBeVisible();
  else await expect(row).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test('login is required and wrong password shows an error', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('E-mail').fill(E2E_USER.email);
  await page.getByLabel('Heslo').fill('spatne-heslo');
  await page.getByLabel('Heslo').press('Enter');
  await expect(page.getByText(/heslo/i).last()).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('create project, tasks and a subtask; data survive reload', async ({ page }) => {
  await login(page);
  await createProject(page, 'Rekonstrukce bytu');
  await addTasks(page, 'Úkoly', ['Objednat dlažbu', 'Domluvit elektrikáře']);

  // Tab při psaní nového řádku ho zanoří pod řádek nad ním (pod-úkol).
  await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
  const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
  await field.fill('Změřit koupelnu');
  await field.press('Tab');
  await field.press('Enter');
  await field.press('Escape');

  const parent = page.getByRole('treeitem', { name: 'Domluvit elektrikáře' });
  await expect(parent).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('treeitem', { name: 'Změřit koupelnu' })).toHaveAttribute(
    'aria-level',
    '2',
  );
  await expect(parent.getByText('0/1')).toBeVisible();

  await reloadAndExpectRow(page, 'Objednat dlažbu');
  await expect(
    page.getByRole('navigation', { name: 'Projekty' }).getByText('Rekonstrukce bytu'),
  ).toBeVisible();
});

test('complete with cascade, then undo from the toast', async ({ page }) => {
  await login(page);
  await page
    .getByRole('link', { name: /Rekonstrukce bytu/ })
    .first()
    .click();
  await page.getByRole('checkbox', { name: 'Dokončit: Domluvit elektrikáře' }).click();
  await expect(toast(page)).toContainText('Dokončeno včetně 1 pod-úkolu');
  await expect(
    page.getByRole('checkbox', { name: 'Znovu otevřít: Domluvit elektrikáře' }),
  ).toBeVisible();

  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Dokončit: Domluvit elektrikáře' }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('checkbox', { name: 'Dokončit: Domluvit elektrikáře' }),
  ).toBeVisible();
});

test('keyboard: focus a row, complete with Space, delete with Del, undo with Ctrl+Z', async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole('link', { name: /Rekonstrukce bytu/ })
    .first()
    .click();
  const row = page.getByRole('treeitem', { name: 'Objednat dlažbu' });
  await row.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('checkbox', { name: 'Znovu otevřít: Objednat dlažbu' }),
  ).toBeAttached();
  await expect(page.getByRole('button', { name: /Dokončené \(1\)/ })).toBeVisible();

  // Druhý úkol smazat klávesou Del a vrátit Ctrl+Z.
  const other = page.getByRole('treeitem', { name: 'Domluvit elektrikáře' });
  await other.focus();
  await page.keyboard.press('Delete');
  await expect(toast(page)).toContainText('Úkol smazán');
  await expect(other).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('treeitem', { name: 'Domluvit elektrikáře' })).toBeVisible();
  await reloadAndExpectRow(page, 'Domluvit elektrikáře');
});

test('add a section and move a task there with „Přesunout do…“', async ({ page }) => {
  await login(page);
  await page
    .getByRole('link', { name: /Rekonstrukce bytu/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Oddíl', exact: true }).click();
  const sectionField = page.getByLabel('Název nového oddílu');
  await sectionField.fill('Backlog');
  await sectionField.press('Enter');
  await sectionField.press('Escape');
  await expect(page.getByRole('heading', { name: 'Backlog', level: 2 })).toBeVisible();

  const row = page.getByRole('treeitem', { name: 'Domluvit elektrikáře' });
  await row.focus();
  await page.keyboard.press('m');
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Hledat oddíl nebo projekt…').fill('Back');
  await dialog.getByPlaceholder('Hledat oddíl nebo projekt…').press('Enter');
  await expect(toast(page)).toContainText('Přesunuto do Backlog');

  // Po obnovení stránky (data ze serveru) je úkol v Backlogu i s pod-úkolem (ukazatel 0/1)
  // a ve zdrojovém oddílu už není.
  await page.reload();
  const backlog = page.getByRole('tree', { name: 'Backlog' });
  const moved = backlog.getByRole('treeitem', { name: 'Domluvit elektrikáře' });
  await expect(moved).toBeVisible();
  await expect(moved.getByText('0/1')).toBeVisible();
  await expect(
    page
      .getByRole('tree', { name: 'Úkoly' })
      .getByRole('treeitem', { name: 'Domluvit elektrikáře' }),
  ).toHaveCount(0);
});

test('task detail edits priority, due date and note', async ({ page }) => {
  await login(page);
  await page
    .getByRole('link', { name: /Rekonstrukce bytu/ })
    .first()
    .click();
  await page.getByRole('treeitem', { name: 'Domluvit elektrikáře' }).focus();
  await page.keyboard.press('Enter');
  const detail = page.getByRole('complementary', { name: 'Detail úkolu' });
  await expect(detail).toBeVisible();
  await expect(page).toHaveURL(/\/u\//);

  await detail.getByRole('button', { name: /Vysoká/ }).click();
  await detail.getByLabel('Termín').fill('2026-12-24');
  await detail.getByLabel('Poznámka').fill('Zavolat po 16. hodině');
  await detail.getByLabel('Poznámka').blur();

  const row = page.getByRole('treeitem', { name: 'Domluvit elektrikáře' });
  await expect(row.getByText('Vysoká')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(
    page.getByRole('treeitem', { name: 'Domluvit elektrikáře' }).getByText('Vysoká'),
  ).toBeVisible();
});

test('archive and restore a project', async ({ page }) => {
  await login(page);
  await createProject(page, 'Starý projekt');
  await page.getByRole('button', { name: 'Akce projektu' }).click();
  await page.getByRole('menuitem', { name: 'Archivovat' }).click();
  await expect(toast(page)).toContainText('Projekt archivován');

  await page.getByRole('link', { name: /Archiv/ }).click();
  await expect(page.getByText('Starý projekt')).toBeVisible();
  await page.getByRole('button', { name: 'Obnovit projekt Starý projekt' }).click();
  await expect(toast(page)).toContainText('Projekt obnoven');
  await page.getByRole('link', { name: 'Všechny projekty' }).click();
  await expect(page.getByRole('heading', { name: 'Starý projekt' })).toBeVisible();
});

test('pages have no WCAG 2.2 A/AA violations (axe)', async ({ page }) => {
  await login(page);
  const scan = async (label) => {
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      result.violations.map(
        (v) =>
          `${label}: ${v.id} ${v.nodes.map((n) => n.target.join(' ') + ' ' + n.failureSummary).join(' | ')}`,
      ),
    ).toEqual([]);
  };
  await scan('S1');
  await page
    .getByRole('link', { name: /Rekonstrukce bytu/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Rekonstrukce bytu', level: 1 })).toBeVisible();
  await scan('S2');
  await page.getByRole('treeitem', { name: 'Domluvit elektrikáře' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/u\//);
  await scan('S3');
});

test('mobile: FAB adds a task and the detail opens full screen @mobile', async ({ page }) => {
  await login(page);
  // Na mobilu je „Nový projekt“ i „Přidat úkol“ plovoucí tlačítko (FAB) s aria-label.
  await page.locator('button[aria-label="Nový projekt"]:visible').click();
  await page.getByRole('dialog').getByLabel('Název projektu').fill('Mobilní projekt');
  await page.getByRole('dialog').getByLabel('Název projektu').press('Enter');
  await expect(page.getByRole('heading', { name: 'Mobilní projekt', level: 1 })).toBeVisible();

  await page.locator('button[aria-label="Přidat úkol"]:visible').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Název úkolu').fill('Z mobilu');
  await sheet.getByLabel('Název úkolu').press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('treeitem', { name: 'Z mobilu' })).toBeVisible();

  await page.getByRole('treeitem', { name: 'Z mobilu' }).getByText('Z mobilu').click();
  await expect(page).toHaveURL(/\/u\//);
  const box = await page.getByRole('complementary', { name: 'Detail úkolu' }).boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(380);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/u\//);
});
