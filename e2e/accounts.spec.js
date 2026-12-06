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

/** Co leží v zařízení: druhy dotazů uložené cache (N7) a počty čekajících změn (snímek, fronta TS41). */
function storedCache(page) {
  return page.evaluate(async () => {
    const open = (name) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
    const read = (db, store, key) =>
      new Promise((resolve, reject) => {
        const request = db.transaction(store).objectStore(store)[key ? 'get' : 'getAll'](key);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
    const cache = await open('onward');
    const state = (await read(cache, 'query-cache', 'onward-cache'))?.clientState;
    cache.close();
    let commands = 0;
    // Databázi fronty nezakládat: bez ní by aplikace nevytvořila své úložiště.
    if ((await indexedDB.databases()).some(({ name }) => name === 'onward-queue')) {
      const queue = await open('onward-queue');
      commands = (await read(queue, 'commands')).length;
      queue.close();
    }
    return {
      queries: (state?.queries ?? []).map((q) => q.queryKey[0]),
      mutations: state?.mutations.length ?? 0,
      commands,
    };
  });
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

  test('a failed sign-out hides data after reload and completes on reconnect (TS25)', async ({
    page,
    context,
  }) => {
    await registerViaUi(page);
    await createProject(page, 'Data před odhlášením');
    await expect.poll(async () => (await storedCache(page)).queries).toContain('projects');
    let networkError = false;
    await page.route('**/api/auth/logout', (route) =>
      networkError ? route.abort('failed') : route.fulfill({ status: 503 }),
    );
    const pending = page.getByRole('heading', { name: 'Odhlášení čeká na potvrzení' });
    const failed = page.waitForResponse(
      (response) => response.url().endsWith('/api/auth/logout') && response.status() === 503,
    );
    await page.getByRole('button', { name: 'Odhlásit se' }).click();
    await failed;
    await expect(pending).toBeVisible();
    await expect(page.getByText('Data před odhlášením')).toHaveCount(0);
    await expect.poll(() => storedCache(page)).toEqual({ queries: [], mutations: 0, commands: 0 });
    expect((await page.request.get('/api/auth/me')).status()).toBe(200);

    let accountRequests = 0;
    page.on('request', (request) => {
      if (request.url().endsWith('/api/auth/me')) accountRequests++;
    });
    networkError = true;
    const disconnected = page.waitForEvent('requestfailed', {
      predicate: (request) => request.url().endsWith('/api/auth/logout'),
    });
    await page.reload();
    await disconnected;
    await expect(pending).toBeVisible();
    await expect(page.getByLabel('Heslo', { exact: true })).toHaveCount(0);
    expect(accountRequests).toBe(0);

    await context.setOffline(true);
    await page.unroute('**/api/auth/logout');
    const confirmed = page.waitForResponse(
      (response) => response.url().endsWith('/api/auth/logout') && response.status() === 204,
    );
    await context.setOffline(false);
    await confirmed;
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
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
          const { queries, mutations, commands } = await storedCache(borrowed);
          return {
            data: queries.filter((kind) => !['me', 'auth-config'].includes(kind)),
            mutations,
            commands,
          };
        })
        .toEqual({ data: [], mutations: 0, commands: 0 });

      // Původní zařízení zůstalo přihlášené.
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Účet', level: 1 })).toBeVisible();
    } finally {
      await borrowedContext.close();
    }
  });

  test('the account page lists signed-in devices; signing out one ends only its session (TS7)', async ({
    page,
    browser,
  }) => {
    const account = await registerViaUi(page);
    const { baseURL, locale, timezoneId } = test.info().project.use;
    const phoneContext = await browser.newContext({
      baseURL,
      locale,
      timezoneId,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    });
    const phone = await phoneContext.newPage();
    try {
      await phone.goto('/login');
      await signIn(phone, account);
      await expect(phone.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();

      await page.getByRole('link', { name: 'Účet' }).click();
      const devices = page
        .getByRole('region', { name: 'Přihlášená zařízení' })
        .getByRole('listitem');
      await expect(devices).toHaveCount(2);
      // Projekt `desktop` posílá User-Agent Chromu pro Windows (devices['Desktop Chrome']).
      await expect(devices.first()).toContainText('Chrome, Windows');
      await expect(devices.first()).toContainText('Toto zařízení');
      await expect(devices.nth(1)).toContainText('Safari, iOS');
      await scanA11y(page, 'účet se zařízeními');

      await devices.nth(1).getByRole('button', { name: 'Odhlásit Safari, iOS' }).click();
      await expect(toast(page)).toContainText('Zařízení Safari, iOS je odhlášené');
      await expect(devices).toHaveCount(1);

      await phone.reload();
      await expect(phone.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Účet', level: 1 })).toBeVisible();
    } finally {
      await phoneContext.close();
    }
  });
});
