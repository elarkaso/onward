import { expect, test } from '@playwright/test';
import { login, scanA11y, toast } from './helpers.js';

test.describe.configure({ mode: 'serial' });

/** Dnešní datum v časovém pásmu testů (Europe/Prague) ± dny, `YYYY-MM-DD`. */
function day(offset = 0) {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(date);
}

/** Data přes API (sdílí cookie s přihlášenou stránkou), aby test nezávisel na UI jiných toků. */
async function seed(page) {
  const api = page.request;
  const id = () => crypto.randomUUID();
  const projectId = id();
  const sectionId = id();
  await api.post('/api/projects', { data: { id: projectId, sectionId, name: 'Pohledy' } });
  const task = async (title, extra = {}) => {
    const taskId = id();
    const res = await api.post('/api/tasks', {
      data: { id: taskId, sectionId, parentId: null, title, ...extra },
    });
    expect(res.ok()).toBe(true);
    return taskId;
  };
  const parent = await task('Připravit cestu');
  await task('Zaplatit zálohu', { due: day(-2), priority: 'high' });
  await task('Vyzvednout pas', { due: day(0), parentId: parent });
  await task('Koupit průvodce', { due: day(1) });
  await task('Rezervovat onsen', { due: day(5), note: 'Hakone, ryokan s výhledem na Fudži.' });
  await task('Daleko v budoucnu', { due: day(40) });
}

test('Dnes: overdue and today across projects; completing from the view can be undone', async ({
  page,
}) => {
  await login(page);
  await seed(page);
  await page.getByRole('link', { name: /^Dnes/ }).click();
  await expect(page.getByRole('heading', { name: 'Dnes', level: 1 })).toBeVisible();

  const overdue = page.getByRole('region', { name: /Po termínu/ });
  const today = page.getByRole('region', { name: /^Dnes/ });
  await expect(overdue.getByRole('link', { name: 'Zaplatit zálohu' })).toBeVisible();
  await expect(today.getByRole('listitem').filter({ hasText: 'Vyzvednout pas' })).toContainText(
    'Pohledy › Úkoly › Připravit cestu',
  );
  await expect(page.getByText('Koupit průvodce')).toHaveCount(0);
  await scanA11y(page, 'Dnes');

  await page.getByRole('checkbox', { name: 'Dokončit: Zaplatit zálohu' }).click();
  await expect(toast(page)).toContainText('Dokončeno');
  await expect(page.getByRole('link', { name: 'Zaplatit zálohu' })).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(page.getByRole('link', { name: 'Zaplatit zálohu' })).toBeVisible();
});

test('Nadcházející: next 14 days grouped by day; the title opens the task detail', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Nadcházející' }).click();
  await expect(page.getByRole('region', { name: /^Zítra · / })).toContainText('Koupit průvodce');
  await expect(page.getByText('Rezervovat onsen')).toBeVisible();
  await expect(page.getByText('Daleko v budoucnu')).toHaveCount(0);
  await scanA11y(page, 'Nadcházející');

  await page.getByRole('link', { name: 'Koupit průvodce' }).click();
  await expect(page).toHaveURL(/\/p\/.+\/u\//);
  await expect(page.getByRole('complementary', { name: 'Detail úkolu' })).toBeVisible();
});

/** Projekt s úkoly `[název, termín]` přes API; vrací název projektu. */
async function seedProject(page, name, tasks) {
  const api = page.request;
  const projectId = crypto.randomUUID();
  const sectionId = crypto.randomUUID();
  await api.post('/api/projects', { data: { id: projectId, sectionId, name } });
  for (const [title, due] of tasks) {
    const res = await api.post('/api/tasks', {
      data: { id: crypto.randomUUID(), sectionId, parentId: null, title, due },
    });
    expect(res.ok()).toBe(true);
  }
}

test('Nadcházející: 7, 14 and 30 days give different results, texts and request, and survive a reload', async ({
  page,
}) => {
  await login(page);
  await seedProject(page, 'Rozsah', [
    ['Rozsah za 6 dní', day(6)],
    ['Rozsah za 10 dní', day(10)],
    ['Rozsah za 25 dní', day(25)],
    ['Rozsah za 40 dní', day(40)],
  ]);
  const view = (days) =>
    page.waitForRequest(
      (request) =>
        request.url().includes('/api/views/upcoming') && request.url().includes(`days=${days}`),
    );
  const range = page.getByRole('radiogroup', { name: 'Rozsah nadcházejících úkolů' });
  const sub = (days) => page.getByText(new RegExp(`v příštích ${days} dnech`));

  const first = view(14);
  await page.getByRole('link', { name: 'Nadcházející' }).click();
  await first;
  await expect(range.getByRole('radio', { name: '14 dní' })).toBeChecked();
  await expect(sub(14)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 6 dní' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 10 dní' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 25 dní' })).toHaveCount(0);
  await scanA11y(page, 'Nadcházející s přepínačem rozsahu');

  const seven = view(7);
  await range.getByText('7 dní', { exact: true }).click();
  await expect(range.getByRole('radio', { name: '7 dní' })).toBeChecked();
  await seven;
  await expect(sub(7)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 6 dní' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 10 dní' })).toHaveCount(0);

  const thirty = view(30);
  await range.getByText('30 dní', { exact: true }).click();
  await expect(range.getByRole('radio', { name: '30 dní' })).toBeChecked();
  await thirty;
  await expect(sub(30)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 25 dní' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 40 dní' })).toHaveCount(0);

  // Obnovení stránky: volba zůstane v zařízení a první dotaz už je na 30 dní.
  const reloaded = view(30);
  await page.reload();
  await reloaded;
  await expect(range.getByRole('radio', { name: '30 dní' })).toBeChecked();
  await expect(sub(30)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rozsah za 25 dní' })).toBeVisible();
});

test('Změna termínu z Dnes a Nadcházející: odložení přesune úkol a Zpět ho vrátí', async ({
  page,
}) => {
  await login(page);
  await seedProject(page, 'Odložení', [
    ['Odložit nákup', day(0)],
    ['Odložit po termínu', day(-3)],
  ]);
  await page.getByRole('link', { name: /^Dnes/ }).click();
  const menu = (title) => page.getByRole('button', { name: `Změnit termín: ${title}` });

  // Nabídka: jen čtyři volby, ovladatelná klávesnicí; vlastní datum je v detailu.
  await menu('Odložit nákup').focus();
  await page.keyboard.press('Enter');
  const items = page.getByRole('menu').getByRole('menuitem');
  await expect(items).toHaveText(['Dnes', 'Zítra', 'Za týden', 'Bez termínu']);
  await expect(items.first()).toBeDisabled();
  await scanA11y(page, 'Nabídka termínu');
  await page.getByRole('menuitem', { name: 'Zítra' }).click();
  await expect(toast(page)).toContainText('Termín změněn: Zítra');
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Nadcházející' }).click();
  await expect(page.getByRole('region', { name: /^Zítra · / })).toContainText('Odložit nákup');
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toHaveCount(0);
  await page.getByRole('link', { name: /^Dnes/ }).click();
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toBeVisible();

  // Po termínu → Dnes zůstane v Dnes, jen přejde ze skupiny „Po termínu“.
  await menu('Odložit po termínu').click();
  await page.getByRole('menuitem', { name: 'Dnes' }).click();
  await expect(toast(page)).toContainText('Termín změněn: Dnes');
  await expect(
    page.getByRole('region', { name: /^Po termínu/ }).getByRole('link', {
      name: 'Odložit po termínu',
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: /^Dnes/ }).getByRole('link', { name: 'Odložit po termínu' }),
  ).toBeVisible();

  // Zítra → úkol je mezi Nadcházejícími.
  await menu('Odložit nákup').click();
  await page.getByRole('menuitem', { name: 'Zítra' }).click();
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Nadcházející' }).click();
  await expect(page.getByRole('region', { name: /^Zítra · / })).toContainText('Odložit nákup');

  // Z Nadcházejících: za týden a bez termínu (zmizí z přehledu), Zpět vrací.
  await menu('Odložit nákup').click();
  await page.getByRole('menuitem', { name: 'Za týden' }).click();
  await expect(toast(page)).toContainText('Termín změněn:');
  await expect(page.getByRole('region', { name: /^Zítra · / })).not.toContainText('Odložit nákup');
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toBeVisible();
  await menu('Odložit nákup').click();
  await page.getByRole('menuitem', { name: 'Bez termínu' }).click();
  await expect(toast(page)).toContainText('Termín odebrán');
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toHaveCount(0);
  await toast(page).getByRole('button', { name: 'Zpět' }).click();
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toBeVisible();

  // Hledání nabídku termínu nemá.
  await page.keyboard.press('/');
  await page.getByLabel('Hledat v úkolech').fill('odlozit');
  await expect(page.getByRole('link', { name: 'Odložit nákup' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Změnit termín/ })).toHaveCount(0);
});

test('Hledat: „/“ opens search, finds title and note without diacritics, Enter opens result', async ({
  page,
}) => {
  await login(page);
  await page.keyboard.press('/');
  await expect(page).toHaveURL(/\/hledat/);
  const input = page.getByLabel('Hledat v úkolech');
  await expect(input).toBeFocused();

  await input.fill('fudzi');
  await expect(page.getByRole('status').filter({ hasText: 'Nalezen 1 úkol' })).toBeVisible();
  const hit = page.getByRole('listitem').filter({ hasText: 'Rezervovat onsen' });
  await expect(hit).toContainText('výhledem na Fudži');
  await expect(hit.locator('mark')).toHaveText('Fudži');
  await scanA11y(page, 'Hledat');

  await input.fill('zaloh');
  await expect(page.getByRole('link', { name: 'Zaplatit zálohu' })).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(/\/p\/.+\/u\//);
  await page.goBack();
  await expect(page).toHaveURL(/\/hledat\?q=zaloh/);
  await expect(page.getByLabel('Hledat v úkolech')).toHaveValue('zaloh');
});
