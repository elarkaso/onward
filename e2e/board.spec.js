import { expect, test } from '@playwright/test';
import { login, scanA11y, toast } from './helpers.js';

const card = (page, title) => page.getByRole('treeitem').filter({ hasText: title });
const column = (page, name) =>
  page.locator('section[data-section-id]').filter({
    has: page.getByRole('heading', { level: 2, name, exact: true }),
  });

/** D1 se šablonou oddílů (N15). */
async function createFromTemplate(page, name, template) {
  await page.getByRole('button', { name: 'Nový projekt' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název projektu').fill(name);
  await dialog.getByText(template, { exact: true }).click();
  await expect(dialog.getByRole('radio', { name: new RegExp(template) })).toBeChecked();
  await dialog.getByRole('button', { name: 'Vytvořit projekt' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

async function addCards(page, sectionName, titles) {
  const field = page.getByLabel(`Název nového úkolu v oddílu ${sectionName}`);
  if (!(await field.isVisible())) {
    await page.getByRole('button', { name: `Nový úkol v oddílu ${sectionName}` }).click();
  }
  for (const title of titles) {
    await field.fill(title);
    await field.press('Enter');
    await expect(card(page, title)).toBeVisible();
  }
  await field.press('Escape');
}

/** Názvy karet sloupce v pořadí (název = první prvek přístupného jména řádku). */
const cardTitles = (page, name) =>
  column(page, name)
    .getByRole('treeitem')
    .evaluateAll((rows) =>
      rows.map(
        (row) =>
          document.getElementById(row.getAttribute('aria-labelledby').split(' ')[0]).textContent,
      ),
    );

/** Karta s fokusem: `sloupec / název`. */
const focusedCard = (page) =>
  page.evaluate(() => {
    const row = document.activeElement?.closest('[role="treeitem"]');
    if (!row) return null;
    const title = document.getElementById(row.getAttribute('aria-labelledby').split(' ')[0]);
    return `${row.closest('section')?.querySelector('h2')?.textContent} / ${title.textContent}`;
  });

test.describe('N14–N16 nástěnka', () => {
  test('Kanban template: board, completion moves to Done, undo and reopen bring it back', async ({
    page,
  }) => {
    await login(page);
    await createFromTemplate(page, 'Web', 'Kanban');
    for (const name of ['Backlog', 'Tento týden', 'Hotovo']) {
      await expect(column(page, name)).toBeVisible();
    }
    await expect(column(page, 'Hotovo').getByText('Dokončené', { exact: true })).toBeVisible();
    // Po založení je otevřený řádek přidání prvního oddílu.
    await addCards(page, 'Backlog', ['Logo', 'Texty']);
    await scanA11y(page, 'nástěnka');

    await card(page, 'Logo').getByRole('checkbox').click();
    await expect(column(page, 'Hotovo').getByRole('treeitem', { name: /Logo/ })).toBeVisible();
    await expect(column(page, 'Backlog').getByRole('treeitem', { name: /Logo/ })).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(column(page, 'Backlog').getByRole('treeitem', { name: /Logo/ })).toBeVisible();

    await card(page, 'Logo').getByRole('checkbox').click();
    await expect(column(page, 'Hotovo').getByRole('treeitem', { name: /Logo/ })).toBeVisible();
    await column(page, 'Hotovo')
      .getByRole('treeitem', { name: /Logo/ })
      .getByRole('checkbox')
      .click();
    await expect(column(page, 'Backlog').getByRole('treeitem', { name: /Logo/ })).toBeVisible();
    expect(await cardTitles(page, 'Backlog')).toEqual(['Logo', 'Texty']);
  });

  test('keyboard: ←/→ between columns, Alt+→ moves the card, Alt+↑/↓ stays in the column', async ({
    page,
  }) => {
    await login(page);
    await createFromTemplate(page, 'Klávesy', 'Kanban');
    await addCards(page, 'Backlog', ['Jedna', 'Dvě']);
    await addCards(page, 'Tento týden', ['Tři']);

    await card(page, 'Dvě').focus();
    await page.keyboard.press('ArrowRight');
    await expect(card(page, 'Tři')).toBeFocused(); // kratší sloupec → jeho poslední karta
    await page.keyboard.press('ArrowLeft');
    await expect(card(page, 'Jedna')).toBeFocused();

    await page.keyboard.press('Alt+ArrowRight');
    // Po Alt Chromium hlásí okno jako neaktivní (`toBeFocused` pak selže), proto activeElement.
    await expect.poll(() => focusedCard(page)).toBe('Tento týden / Jedna');
    expect(await cardTitles(page, 'Tento týden')).toEqual(['Jedna', 'Tři']);
    await page.keyboard.press('Alt+ArrowUp'); // už nahoře: do jiného sloupce nepřeskočí
    expect(await cardTitles(page, 'Tento týden')).toEqual(['Jedna', 'Tři']);
    await page.keyboard.press('Alt+ArrowRight'); // do oddílu pro dokončené = dokončení
    const done = column(page, 'Hotovo').getByRole('treeitem', { name: /Jedna/ });
    await expect(done.getByRole('checkbox')).toBeChecked();
  });

  test('dragging a card with the mouse to another column', async ({ page }) => {
    await login(page);
    await createFromTemplate(page, 'Tažení karet', 'Kanban');
    await addCards(page, 'Backlog', ['Karta']);
    const source = card(page, 'Karta');
    await source.hover();
    const grip = source.locator('> span[aria-hidden="true"]').first();
    const from = await grip.boundingBox();
    const target = await column(page, 'Tento týden').boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 15 });
    await page.mouse.up();
    await expect(
      column(page, 'Tento týden').getByRole('treeitem', { name: /Karta/ }),
    ).toBeVisible();
  });

  test('layout from the view menu is stored on the server; collapsed column is a strip', async ({
    page,
  }) => {
    await login(page);
    await createFromTemplate(page, 'Přepínání', 'Prázdný');
    await expect(page.locator('[data-tree-root="list"]')).toBeVisible();
    await page.getByRole('button', { name: /Zobrazení projektu/ }).click();
    await page.getByRole('menuitemradio', { name: /Nástěnka/ }).click();
    await expect(page.getByRole('group', { name: 'Nástěnka' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('group', { name: 'Nástěnka' })).toBeVisible();

    await page.getByRole('button', { name: 'Sbalit oddíl Úkoly' }).click();
    const strip = page.getByRole('button', { name: /Rozbalit oddíl Úkoly/ });
    await expect(strip).toHaveAttribute('aria-expanded', 'false');
    await scanA11y(page, 'sbalený sloupec');
    await strip.click();
    await expect(page.getByRole('heading', { name: 'Úkoly', level: 2 })).toBeVisible();
  });

  test('archive a section: it disappears, the project menu lists it and restores it', async ({
    page,
  }) => {
    await login(page);
    await createFromTemplate(page, 'Odložené oddíly', 'Kanban');
    await addCards(page, 'Backlog', ['Stará karta']);
    await page.getByRole('button', { name: 'Akce oddílu Backlog' }).click();
    await page.getByRole('menuitem', { name: 'Archivovat oddíl' }).click();
    await expect(toast(page)).toContainText('Oddíl „Backlog“ archivován');
    await expect(column(page, 'Backlog')).toHaveCount(0);

    // Úkol archivovaného oddílu najde hledání, ale jen pro čtení (i v detailu).
    const projectUrl = page.url();
    await page.goto('/hledat?q=Star%C3%A1%20karta');
    const result = page.getByRole('listitem').filter({ hasText: 'Stará karta' });
    await expect(result.getByRole('checkbox')).toBeDisabled();
    await result.getByRole('link', { name: 'Stará karta' }).click();
    const detail = page.getByRole('complementary', { name: 'Detail úkolu' });
    await expect(detail.getByRole('checkbox')).toBeDisabled();
    await page.goto(projectUrl);

    await page.getByRole('button', { name: 'Akce projektu' }).click();
    await page.getByRole('menuitem', { name: 'Archivované oddíly (1)…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Archivované oddíly' });
    await expect(dialog.getByText('Backlog')).toBeVisible();
    await scanA11y(page, 'archivované oddíly');
    await dialog.getByRole('button', { name: 'Obnovit oddíl Backlog' }).click();
    await dialog.getByRole('button', { name: 'Zavřít' }).click();
    await expect(
      column(page, 'Backlog').getByRole('treeitem', { name: /Stará karta/ }),
    ).toBeVisible();
  });

  test('mobile: one section picker with caption, position and options @mobile', async ({
    page,
  }) => {
    await login(page);
    await createFromTemplate(page, 'Mobilní nástěnka', 'Kanban');
    await addCards(page, 'Backlog', ['Logo']);
    // N19: žádná řada záložek, jedno tlačítko s názvem, pozicí a šipkou
    await expect(page.getByRole('navigation', { name: 'Oddíly nástěnky' })).toHaveCount(0);
    const picker = page.getByRole('button', { name: /^Oddíl / });
    await expect(picker).toHaveAccessibleName('Oddíl Backlog 1 / 3');
    await expect(picker).toContainText('Backlog');
    await expect(picker).toContainText('1 / 3');
    expect((await picker.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await expect(picker).toHaveCSS('border-top-width', '0px');
    await scanA11y(page, 'mobilní nástěnka');

    // nabídka: všechny oddíly s počtem otevřených úkolů, aktuální zaškrtnutý
    await picker.click();
    const menu = page.getByRole('menu');
    const options = menu.getByRole('menuitemradio');
    await expect(options).toHaveCount(3);
    await expect(options.nth(0)).toHaveAccessibleName('Backlog 1 otevřený úkol');
    await expect(options.nth(0)).toHaveAttribute('aria-checked', 'true');
    await expect(options.nth(1)).toHaveAttribute('aria-checked', 'false');
    for (const box of await options.evaluateAll((all) =>
      all.map((option) => option.getBoundingClientRect().height),
    )) {
      expect(box).toBeGreaterThanOrEqual(44);
    }
    await scanA11y(page, 'mobilní nástěnka, nabídka oddílů');

    // výběr posune sloupec a přepínač ho ukáže
    await options.filter({ hasText: 'Hotovo' }).click();
    await expect(menu).toHaveCount(0);
    await expect(picker).toHaveAccessibleName('Oddíl Hotovo 3 / 3');
    await expect(column(page, 'Hotovo')).toBeInViewport();
    await expect(picker).toBeFocused();

    // posun nástěnky (swipe) mění text tlačítka
    const board = page.getByRole('group', { name: 'Nástěnka' });
    await board.evaluate((element) => element.scrollTo({ left: 0, behavior: 'instant' }));
    await expect(picker).toHaveAccessibleName('Oddíl Backlog 1 / 3');
    await expect(column(page, 'Backlog')).toBeInViewport();

    // klávesnice: Enter otevře nabídku na aktuálním oddílu, šipka a Enter vyberou další
    await picker.focus();
    await page.keyboard.press('Enter');
    await expect(options.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(picker).toHaveAccessibleName('Oddíl Tento týden 2 / 3');
    await expect(column(page, 'Tento týden')).toBeInViewport();
    await expect(picker).toBeFocused();

    // sbalený oddíl je v nabídce ztlumený a popsaný slovem
    await page.getByRole('button', { name: 'Sbalit oddíl Tento týden' }).click();
    await picker.click();
    await expect(options.nth(1)).toHaveAccessibleName('Tento týden sbalený 0 otevřených úkolů');
    await expect(options.nth(1)).toContainText('sbalený');
    await scanA11y(page, 'mobilní nástěnka, sbalený oddíl v nabídce');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(picker).toBeFocused();
  });
});
