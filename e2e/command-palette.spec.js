import { expect, test } from '@playwright/test';
import { login, scanA11y } from './helpers.js';

const palette = (page) => page.getByRole('dialog', { name: 'Paleta příkazů' });
const search = (page) => palette(page).getByRole('combobox');
const option = (page, name) => palette(page).getByRole('option', { name });

/** Data přes API (sdílí cookie s přihlášenou stránkou). */
async function project(page, name, sectionNames, extra = {}) {
  const id = crypto.randomUUID();
  const sections = sectionNames.map((sectionName) => ({
    id: crypto.randomUUID(),
    name: sectionName,
  }));
  const response = await page.request.post('/api/projects', {
    data: { id, name, sections, ...extra(sections) },
  });
  expect(response.ok()).toBe(true);
  return { id, name, sections };
}

async function task(page, sectionId, title) {
  const id = crypto.randomUUID();
  const response = await page.request.post('/api/tasks', { data: { id, title, sectionId } });
  expect(response.ok()).toBe(true);
  return id;
}

/**
 * Zahrada (oddíl „Hotovo“ pro dokončené je poslední) a Byt s úkolem k hledání. Databáze se mezi
 * testy nemaže, proto má každý název vlastní příponu: hledání pak najde právě tyto položky.
 */
async function seed(page, view = 'list') {
  const token =
    Math.random()
      .toString(36)
      .replace(/[^a-z]/g, '')
      .slice(0, 6) || 'xyz';
  const name = (base) => `${base} ${token}`;
  const garden = await project(
    page,
    name('Zahrada'),
    [name('Plánování'), name('Dlažba'), name('Hotovo')],
    (sections) => ({ view, doneSectionId: sections[2].id }),
  );
  const flat = await project(page, name('Byt'), [name('Kuchyň')], () => ({}));
  const taskTitle = name('Roztřídit požadavky');
  const taskId = await task(page, flat.sections[0].id, taskTitle);
  return { token, name, garden, flat, taskId, taskTitle };
}

/** Počet zápisů, které stránka od volání odeslala na API. */
function trackWrites(page) {
  const writes = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/') && request.method() !== 'GET') writes.push(request.url());
  });
  return writes;
}

const heading = (page, name) => page.getByRole('heading', { name, level: 2, exact: true });

test.describe('N17 paleta příkazů', () => {
  test('Ctrl+K opens even with single-key shortcuts off, Escape returns focus, axe is clean', async ({
    page,
  }) => {
    await login(page);
    const { garden } = await seed(page);
    // Jednoklávesové zkratky vypnuté (WCAG 2.1.4): `$mod+k` platí dál.
    await page.evaluate(() =>
      localStorage.setItem(
        'onward.shortcuts',
        JSON.stringify({ state: { singleKeys: false, quickParse: true }, version: 0 }),
      ),
    );
    await page.reload();
    const link = page
      .getByRole('navigation', { name: 'Projekty' })
      .getByRole('link', { name: new RegExp(`^${garden.name}`) });
    await link.focus();

    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await expect(search(page)).toBeFocused();
    await expect(option(page, new RegExp(`^${garden.name}`))).toBeVisible();
    await expect(option(page, /^Nový úkol/)).toBeVisible();
    await scanA11y(page, 'N17: paleta příkazů');

    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await expect(link).toBeFocused();

    // Ctrl+K v textovém poli (stránka hledání) paletu také otevře; druhé Ctrl+K ji zavře.
    await page.goto('/hledat');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toHaveCount(0);

    // Otevřený jiný dialog paletu nepustí (Enter v něm by mohl něco smazat nebo importovat).
    await page.getByRole('button', { name: 'Vzhled a zkratky' }).click();
    await expect(page.getByRole('dialog', { name: /Vzhled a klávesové zkratky/ })).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(palette(page)).toHaveCount(0);
  });

  test('pointer: the sidebar button opens it and a click runs a command', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Paleta příkazů' }).click();
    await expect(palette(page)).toBeVisible();
    await option(page, /^Dnes/).click();
    await expect(page).toHaveURL(/\/dnes$/);
    await expect(palette(page)).toHaveCount(0);
  });

  test('jumps to a project, a section (no diacritics) and a task from the server', async ({
    page,
  }) => {
    await login(page);
    const { token, name, garden, flat, taskId, taskTitle } = await seed(page);
    const writes = trackWrites(page);

    await page.keyboard.press('Control+k');
    await search(page).fill(`zahrada ${token}`);
    await option(page, new RegExp(`^${garden.name}`))
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/p/${garden.id}$`));
    await expect(page.getByRole('heading', { name: garden.name, level: 1 })).toBeVisible();

    await page.keyboard.press('Control+k');
    await search(page).fill(`dlazba ${token}`);
    await expect(option(page, new RegExp(`^${name('Dlažba')}`))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    // Skok = výběr oddílu: fokus na jeho názvu, žádné pole pro nový úkol.
    await expect(heading(page, name('Dlažba'))).toBeFocused();
    await expect(page.getByLabel(/Název nového úkolu/)).toHaveCount(0);

    await page.keyboard.press('Control+k');
    await search(page).fill(`roztrid ${token}`);
    const found = option(page, new RegExp(taskTitle));
    await expect(found).toContainText(`${flat.name} › ${name('Kuchyň')}`);
    await expect(found).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/p/${flat.id}/u/${taskId}$`));
    await expect(page.getByRole('textbox', { name: 'Název úkolu' })).toHaveValue(taskTitle);
    expect(writes).toEqual([]);
  });

  test('New task: inside a project the first section that takes tasks, elsewhere a chosen one', async ({
    page,
  }) => {
    await login(page);
    const { token, name, garden } = await seed(page);

    await page.goto(`/p/${garden.id}`);
    await expect(heading(page, name('Plánování'))).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(
      option(page, new RegExp(`^Nový úkol\\s*${garden.name} › ${name('Plánování')}`)),
    ).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    const planning = page.getByLabel(`Název nového úkolu v oddílu ${name('Plánování')}`);
    await expect(planning).toBeFocused();
    await planning.fill('Z palety');
    await planning.press('Enter');
    await expect(page.getByRole('treeitem', { name: 'Z palety' })).toBeVisible();
    await planning.press('Escape');

    // Mimo projekt: paleta nechá vybrat oddíl; oddíl pro dokončené mezi cíli není.
    await page.getByRole('link', { name: /^Dnes/ }).click();
    await expect(page.getByRole('heading', { name: 'Dnes', level: 1 })).toBeVisible();
    await page.keyboard.press('Control+k');
    await option(page, /^Nový úkol/).click();
    await expect(palette(page).getByText('Nový úkol: vyberte oddíl')).toBeVisible();
    await search(page).fill(token);
    await expect(option(page, name('Dlažba'))).toBeVisible();
    await expect(option(page, name('Hotovo'))).toHaveCount(0);
    await scanA11y(page, 'N17: výběr oddílu pro nový úkol');
    // Esc se nejdřív vrátí k příkazům a až druhé zavře paletu.
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeVisible();
    await expect(option(page, /^Nový projekt/)).toBeVisible();
    await option(page, /^Nový úkol/).click();
    await search(page).fill(`dlazba ${token}`);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/p/${garden.id}$`));
    const paving = page.getByLabel(`Název nového úkolu v oddílu ${name('Dlažba')}`);
    await expect(paving).toBeFocused();
    await paving.fill('Koupit dlažbu');
    await paving.press('Enter');
    await expect(page.getByRole('treeitem', { name: 'Koupit dlažbu' })).toBeVisible();
  });

  test('Shift+Enter on a section adds a task there, Enter only shows it', async ({ page }) => {
    await login(page);
    const { token, name, garden } = await seed(page);
    await page.goto(`/p/${garden.id}`);
    await expect(heading(page, name('Plánování'))).toBeVisible();
    // Dlažba není výchozí cíl „Nový úkol“ v projektu: Shift+Enter platí pro vybraný oddíl.
    await page.keyboard.press('Control+k');
    await search(page).fill(`dlazba ${token}`);
    await expect(option(page, new RegExp(`^${name('Dlažba')}`))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByLabel(`Název nového úkolu v oddílu ${name('Dlažba')}`)).toBeFocused();
  });

  test('global commands: Today, Upcoming, Trash, new project, theme and language', async ({
    page,
  }) => {
    await login(page);
    const run = async (query, name) => {
      await page.keyboard.press('Control+k');
      await search(page).fill(query);
      await option(page, name).click();
    };
    await run('dnes', /^Dnes/);
    await expect(page.getByRole('heading', { name: 'Dnes', level: 1 })).toBeVisible();
    await run('nadch', /^Nadcházející/);
    await expect(page.getByRole('heading', { name: 'Nadcházející', level: 1 })).toBeVisible();
    await run('kos', /^Koš/);
    await expect(page.getByRole('heading', { name: 'Koš', level: 1 })).toBeVisible();

    await run('nový projekt', /^Nový projekt/);
    const newProject = page.getByRole('dialog', { name: /Nový projekt/ });
    await expect(newProject).toBeVisible();
    await expect(newProject.getByLabel('Název projektu')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(newProject).toHaveCount(0);

    await run('tmav', 'Vzhled: Tmavé');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'onward-red-dark');

    await run('english', 'Jazyk: English');
    await page.keyboard.press('Control+k');
    await expect(
      page.getByRole('dialog', { name: 'Command palette' }).getByRole('option', { name: /^Today/ }),
    ).toBeVisible();
    await scanA11y(page, 'N17: command palette in English');
  });

  test('offline offers only the cached projects and sections', async ({ page, context }) => {
    await login(page);
    const { token, name, garden } = await seed(page);
    await page.reload();
    await expect(
      page
        .getByRole('navigation', { name: 'Projekty' })
        .getByRole('link', { name: new RegExp(`^${garden.name}`) }),
    ).toBeVisible();
    await context.setOffline(true);
    try {
      await expect(page.getByRole('status').filter({ hasText: 'Jste offline' })).toBeVisible();
      await page.keyboard.press('Control+k');
      await search(page).fill(`kuchyn ${token}`);
      await expect(option(page, new RegExp(`^${name('Kuchyň')}`))).toBeVisible();
      await expect(palette(page).getByRole('status')).toContainText('Jste offline');
      await search(page).fill(`roztrid ${token}`);
      await expect(option(page, /Roztřídit/)).toHaveCount(0);
      await search(page).fill(`zahrada ${token}`);
      await expect(option(page, new RegExp(`^${garden.name}`)).first()).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test('on a phone, jumping to a section scrolls the horizontal board @mobile', async ({
    page,
  }) => {
    await login(page);
    const { token, name, garden } = await seed(page, 'board');
    await page.goto(`/p/${garden.id}`);
    const picker = page.getByRole('button', { name: /^Oddíl / });
    await expect(picker).toHaveAccessibleName(`Oddíl ${name('Plánování')} 1 / 3`);

    await page.getByRole('button', { name: 'Otevřít navigaci' }).click();
    await page.getByRole('button', { name: 'Paleta příkazů' }).click();
    await expect(palette(page)).toBeVisible();
    await search(page).fill(`dlazba ${token}`);
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    const column = page
      .locator('section[data-section-id]')
      .filter({ has: heading(page, name('Dlažba')) });
    await expect(column).toBeInViewport({ ratio: 0.5 });
    await expect(picker).toHaveAccessibleName(`Oddíl ${name('Dlažba')} 2 / 3`);
    await expect(heading(page, name('Dlažba'))).toBeFocused();

    // Nový úkol v oddílu na druhém konci nástěnky: sloupec se ukáže a pole dostane fokus.
    await page.keyboard.press('Control+k');
    await search(page).fill(`planovani ${token}`);
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByLabel(`Název nového úkolu v oddílu ${name('Plánování')}`)).toBeFocused();
    await expect(picker).toHaveAccessibleName(`Oddíl ${name('Plánování')} 1 / 3`);
  });
});
