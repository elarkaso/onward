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
