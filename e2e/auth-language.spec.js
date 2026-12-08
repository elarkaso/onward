import { expect, test } from '@playwright/test';
import { scanA11y } from './helpers.js';

// N28: přepínač jazyka na přihlášení a registraci (každý test má čistý kontext = čistý localStorage).
test.describe('Jazyk na přihlášení a registraci (N28)', () => {
  test('přihlášení: přepnutí do angličtiny, <html lang>, přístupnost a trvalost volby', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Přihlášení', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await scanA11y(page, 'login cs');

    const group = page.getByRole('radiogroup', { name: 'Jazyk / Language' });
    await group.getByText('English', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
    await expect(page.locator('html[lang=en]')).toHaveCount(1);
    await expect(group.getByRole('radio', { name: 'English' })).toBeChecked();
    await scanA11y(page, 'login en');

    // Volba přežije obnovení stránky (stejný store jako po přihlášení).
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
    await expect(page.locator('html[lang=en]')).toHaveCount(1);
  });

  test('registrace: přepnutí do angličtiny a zpět do češtiny', async ({ page }) => {
    await page.goto('/registrace');
    await expect(page.getByRole('heading', { name: 'Nový účet', level: 1 })).toBeVisible();
    await scanA11y(page, 'registrace cs');

    const group = page.getByRole('radiogroup', { name: 'Jazyk / Language' });
    await group.getByText('English', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'New account', level: 1 })).toBeVisible();
    await expect(page.locator('html[lang=en]')).toHaveCount(1);
    await scanA11y(page, 'registrace en');

    // Odkaz na přihlášení drží zvolený jazyk.
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();

    await group.getByText('Čeština', { exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Přihlášení', level: 1 })).toBeVisible();
    await expect(page.locator('html[lang=cs]')).toHaveCount(1);
  });
});
