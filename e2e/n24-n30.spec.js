import { expect, test } from '@playwright/test';
import { login, scanA11y, toast } from './helpers.js';

test.describe.configure({ mode: 'serial' });

/** Dnešní datum v časovém pásmu testů (Europe/Prague), `YYYY-MM-DD`. */
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());

/** Projekt přes API (sdílí cookie s přihlášenou stránkou); vrací pomocníky pro úkoly. */
async function seedProject(page, name) {
  const api = page.request;
  const projectId = crypto.randomUUID();
  const sectionId = crypto.randomUUID();
  expect((await api.post('/api/projects', { data: { id: projectId, sectionId, name } })).ok()).toBe(
    true,
  );
  const task = async (title, extra = {}, inSection = sectionId) => {
    const id = crypto.randomUUID();
    const res = await api.post('/api/tasks', {
      data: { id, sectionId: inSection, parentId: null, title, ...extra },
    });
    expect(res.ok()).toBe(true);
    return id;
  };
  return { api, projectId, sectionId, task };
}

const openProject = async (page, name) => {
  await page.getByRole('navigation', { name: 'Projekty' }).getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

test('N24: search „Jen otevřené“ filters on the server and survives the task detail', async ({
  page,
}) => {
  await login(page);
  const { api, task } = await seedProject(page, 'Dílna N24');
  await task('Hoblík naostřit');
  const done = await task('Hoblík koupit');
  await api.post(`/api/tasks/${done}/complete`);

  await page.goto('/hledat');
  await page.getByLabel('Hledat v úkolech').fill('hoblík');
  await expect(page.getByRole('link', { name: 'Hoblík koupit' })).toBeVisible();
  await page.getByText('Jen otevřené').click();
  await expect(page).toHaveURL(/open=1/);
  await expect(page.getByRole('link', { name: 'Hoblík koupit' })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Nalezen 1 úkol' })).toBeVisible();
  await scanA11y(page, 'Hledání, jen otevřené');

  await page.getByRole('link', { name: 'Hoblík naostřit' }).click();
  await expect(page.getByRole('complementary', { name: 'Detail úkolu' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('checkbox', { name: 'Jen otevřené' })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Hoblík naostřit' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hoblík koupit' })).toHaveCount(0);
});

test('N27: „Bez termínu“ in the navigation and the palette; a quick due date moves the task out', async ({
  page,
}) => {
  await login(page);
  const { task } = await seedProject(page, 'Chata N27');
  await task('Okapy N27');
  await task('Komín N27', { due: today() });

  await page.getByRole('link', { name: 'Bez termínu' }).click();
  await expect(page.getByRole('heading', { name: 'Bez termínu', level: 1 })).toBeVisible();
  const group = page.getByRole('region', { name: /^Chata N27/ });
  await expect(group.getByRole('link', { name: 'Okapy N27' })).toBeVisible();
  await expect(page.getByText('Komín N27')).toHaveCount(0);
  await scanA11y(page, 'Bez termínu');

  await page.getByRole('button', { name: 'Změnit termín: Okapy N27' }).click();
  await page.getByRole('menuitem', { name: 'Zítra' }).click();
  await expect(toast(page)).toContainText('Termín změněn');
  await expect(page.getByRole('link', { name: 'Okapy N27' })).toHaveCount(0);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('bez termin');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/bez-terminu$/);
});

test('N25, N26, N29: rename in the row, priority and due keys, duplicate with undo', async ({
  page,
}) => {
  await login(page);
  const { task } = await seedProject(page, 'Řádek N25');
  const paint = await task('Malovat');
  await task('Koupit barvu', { parentId: paint });
  await task('Uklidit');
  await openProject(page, 'Řádek N25');

  // N25: F2, nový název, Enter; fokus zůstane na řádku.
  const tidy = page.getByRole('treeitem', { name: /^Uklidit/ });
  await tidy.focus();
  await page.keyboard.press('F2');
  const editor = page.getByRole('textbox', { name: 'Přejmenovat úkol Uklidit' });
  await expect(editor).toBeFocused();
  await scanA11y(page, 'Úprava názvu v řádku');
  await editor.fill('Uklidit dílnu');
  await editor.press('Enter');
  const renamed = page.getByRole('treeitem', { name: /^Uklidit dílnu/ });
  await expect(renamed).toBeFocused();

  // N26: priorita a rychlý termín nad řádkem s fokusem.
  await page.keyboard.press('1');
  await expect(toast(page)).toContainText('Priorita: Vysoká');
  await expect(renamed).toContainText('Vysoká');
  await page.keyboard.press('d');
  await page.getByRole('menuitem', { name: 'Zítra' }).click();
  await expect(renamed).toContainText('Zítra');

  // N29: menu řádku → Duplikovat; kopie i s pod-úkolem, „Zpět“ ji odebere.
  const painting = page.getByRole('treeitem', { name: /^Malovat/ });
  await painting.hover();
  await painting.getByRole('button', { name: 'Další akce' }).click();
  await page.getByRole('menuitem', { name: 'Duplikovat' }).click();
  await expect(toast(page)).toContainText('Úkol zduplikován');
  await expect(painting).toHaveCount(2);
  await expect(painting.nth(1)).toContainText('0/1');
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(painting).toHaveCount(1);

  // N29: paleta nad řádkem s fokusem.
  await renamed.focus();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('duplikovat');
  await expect(page.getByRole('option', { name: /Duplikovat úkol/ })).toContainText(
    'Uklidit dílnu',
  );
  await page.keyboard.press('Enter');
  await expect(toast(page)).toContainText('Úkol zduplikován');
  await expect(page.getByRole('treeitem', { name: /^Uklidit dílnu/ })).toHaveCount(2);
});

test('N30: archived section is browsable read-only and can be deleted to the trash and restored', async ({
  page,
}) => {
  await login(page);
  const { api, projectId, task } = await seedProject(page, 'Sklep N30');
  const old = crypto.randomUUID();
  await api.post(`/api/projects/${projectId}/sections`, { data: { id: old, name: 'Zimní věci' } });
  const sledge = await task('Sáně', {}, old);
  await task('Namazat skluznice', { parentId: sledge }, old);
  await api.post(`/api/sections/${old}/archive`);
  await openProject(page, 'Sklep N30');

  await page.getByRole('button', { name: 'Akce projektu' }).click();
  await page.getByRole('menuitem', { name: /Archivované oddíly/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Archivované oddíly' });
  await dialog.getByRole('button', { name: 'Zobrazit úkoly oddílu Zimní věci' }).click();
  const tree = dialog.getByRole('tree', { name: 'Zimní věci' });
  const sled = tree.getByRole('treeitem', { name: /^Sáně/ });
  await expect(sled).toHaveAttribute('aria-level', '1');
  await expect(tree.getByRole('checkbox').first()).toBeDisabled();
  await sled.focus();
  await page.keyboard.press('ArrowRight');
  await expect(tree.getByRole('treeitem', { name: /^Namazat skluznice/ })).toHaveAttribute(
    'aria-level',
    '2',
  );
  await scanA11y(page, 'Archivovaný oddíl');

  await dialog.getByRole('button', { name: 'Smazat oddíl Zimní věci' }).click();
  await page.getByRole('button', { name: 'Smazat oddíl', exact: true }).click();
  await expect(toast(page)).toContainText('Oddíl smazán');
  await expect(dialog.getByText('Zimní věci')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: /^Koš/ }).click();
  await page.getByRole('button', { name: 'Obnovit: Zimní věci' }).click();
  await expect(toast(page)).toBeVisible();
  await openProject(page, 'Sklep N30');
  await page.getByRole('button', { name: 'Akce projektu' }).click();
  await page.getByRole('menuitem', { name: /Archivované oddíly/ }).click();
  await expect(
    page.getByRole('dialog', { name: 'Archivované oddíly' }).getByText('Zimní věci'),
  ).toBeVisible();
});
