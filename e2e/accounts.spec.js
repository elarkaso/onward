import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

/** Registrace přes odkaz z přihlášení; vrátí přihlašovací údaje nového účtu. */
async function registerViaUi(page) {
  const account = {
    email: `novy-${crypto.randomUUID()}@onward.local`,
    password: 'nove-dlouhe-heslo',
  };
  await page.goto('/login');
  await page.getByRole('link', { name: 'Vytvořit účet' }).click();
  await expect(page.getByRole('heading', { name: 'Nový účet', level: 1 })).toBeVisible();
  await scanA11y(page, 'registrace');
  await page.getByLabel('E-mail').fill(account.email);
  await page.getByLabel('Heslo').fill(account.password);
  await page.getByRole('button', { name: 'Vytvořit účet' }).click();
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
  return account;
}

async function signOut(page) {
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
}

async function signIn(page, { email, password }) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill(password);
  await page.getByLabel('Heslo').press('Enter');
}

/** Co leží v uložené cache N7 (IndexedDB): druhy dotazů a počet čekajících změn. */
function storedCache(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('onward');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction('query-cache').objectStore('query-cache').get('onward-cache');
          get.onerror = () => reject(get.error);
          get.onsuccess = () => {
            const state = get.result?.clientState;
            db.close();
            resolve({
              queries: (state?.queries ?? []).map((q) => q.queryKey[0]),
              mutations: state?.mutations.length ?? 0,
            });
          };
        };
      }),
  );
}

test.describe('N11 více uživatelů', () => {
  test('a new account starts empty and its data stay private', async ({ page }) => {
    const account = await registerViaUi(page);
    await expect(page.getByText('Zatím žádný projekt')).toBeVisible();
    await createProject(page, 'Soukromý projekt');
    await signOut(page);

    await login(page);
    await expect(page.getByRole('navigation', { name: 'Projekty' })).toBeVisible();
    await expect(page.getByText('Soukromý projekt')).toHaveCount(0);
    await signOut(page);

    await signIn(page, account);
    await expect(page.getByRole('link', { name: /Soukromý projekt/ }).first()).toBeVisible();
  });

  test('changes the password and deletes the account with all data', async ({ page }) => {
    const account = await registerViaUi(page);
    await createProject(page, 'Ke smazání');
    await page.getByRole('link', { name: 'Účet' }).click();
    await expect(page.getByRole('heading', { name: 'Účet', level: 1 })).toBeVisible();
    await expect(page.getByText(`Přihlášeni jako ${account.email}`)).toBeVisible();
    await scanA11y(page, 'účet');

    await page.getByLabel('Současné heslo').fill(account.password);
    await page.getByLabel('Nové heslo').fill('jeste-delsi-heslo');
    await page.getByRole('button', { name: 'Změnit heslo' }).click();
    await expect(toast(page)).toContainText('Heslo změněno');

    await signOut(page);
    await signIn(page, account);
    await expect(page.getByRole('alert')).toContainText('Nesprávný e-mail nebo heslo');
    await signIn(page, { ...account, password: 'jeste-delsi-heslo' });
    await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();

    await page.getByRole('link', { name: 'Účet' }).click();
    await page.getByRole('button', { name: 'Smazat účet…' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByLabel('Heslo')).toBeFocused();
    await scanA11y(page, 'smazání účtu');
    await dialog.getByLabel('Heslo').fill('jeste-delsi-heslo');
    await dialog.getByRole('button', { name: 'Smazat účet natrvalo' }).click();
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Účet byl smazán');

    await signIn(page, { ...account, password: 'jeste-delsi-heslo' });
    await expect(page.getByRole('alert')).toContainText('Nesprávný e-mail nebo heslo');
  });

  test('signing out other devices deletes the data stored on the borrowed device (TS3)', async ({
    page,
    browser,
  }) => {
    const account = await registerViaUi(page);
    await createProject(page, 'Na cizím počítači');

    // Druhý prohlížeč (vlastní cookie i IndexedDB) se stejnými volbami jako projekt.
    const { baseURL, locale, timezoneId } = test.info().project.use;
    const borrowedContext = await browser.newContext({ baseURL, locale, timezoneId });
    const borrowed = await borrowedContext.newPage();
    try {
      await borrowed.goto('/login');
      await signIn(borrowed, account);
      await expect(borrowed.getByRole('link', { name: /Na cizím počítači/ }).first()).toBeVisible();
      await expect.poll(async () => (await storedCache(borrowed)).queries).toContain('projects');

      await page.getByRole('link', { name: 'Účet' }).click();
      await page.getByRole('button', { name: 'Odhlásit ostatní zařízení' }).click();
      await expect(toast(page)).toContainText('Ostatní zařízení jsou odhlášená');

      // Cizí počítač: znovu otevřená aplikace z uložené cache narazí na 401 SESSION_REVOKED.
      await borrowed.reload();
      await expect(borrowed.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
      await expect(borrowed.getByRole('status')).toContainText(
        'Přihlášení na tomto zařízení bylo ukončeno',
      );
      await scanA11y(borrowed, 'odvolané přihlášení');
      await expect
        .poll(async () => {
          const { queries, mutations } = await storedCache(borrowed);
          return {
            data: queries.filter((kind) => !['me', 'auth-config'].includes(kind)),
            mutations,
          };
        })
        .toEqual({ data: [], mutations: 0 });

      // Původní zařízení zůstalo přihlášené.
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Účet', level: 1 })).toBeVisible();
    } finally {
      await borrowedContext.close();
    }
  });
});
