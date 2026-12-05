import { expect, test } from '@playwright/test';
import { createProject, login } from './helpers.js';

/**
 * TS1: produkční build (projekt `pwa`, `vite preview` s hlavičkami z Caddyfile) pod CSP.
 * Porušení CSP aplikaci nerozbije hlasitě (zablokovaný styl nebo skript jen chybí), proto
 * test sbírá události `securitypolicyviolation` i hlášky konzole a čeká, že nebudou žádné.
 */
test.describe('TS1 bezpečnostní hlavičky', () => {
  test('the production build runs under the CSP without violations @pwa', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', (message) => {
      if (/Content Security Policy|Refused to/i.test(message.text()))
        consoleErrors.push(message.text());
    });
    await page.addInitScript(() => {
      window.cspViolations = [];
      document.addEventListener('securitypolicyviolation', (event) =>
        window.cspViolations.push(`${event.violatedDirective} ${event.blockedURI}`),
      );
    });

    const response = await page.goto('/login');
    const headers = response.headers();
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['content-security-policy']).not.toContain('unsafe-');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');

    await login(page);
    await createProject(page, 'Pod CSP');
    const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
    if (!(await field.isVisible())) {
      await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
    }
    await field.fill('Úkol pod CSP');
    await field.press('Enter');
    await expect(page.getByRole('treeitem', { name: 'Úkol pod CSP' })).toBeVisible();
    await field.press('Escape');
    await page.getByRole('treeitem', { name: 'Úkol pod CSP' }).getByText('Úkol pod CSP').click();
    const detail = page.getByRole('complementary', { name: 'Detail úkolu' });
    await detail.getByLabel('Poznámka').fill('Poznámka pod CSP');
    await detail.getByLabel('Poznámka').blur();

    // Písmo Inter (soubor z /assets) i ikony (SVG sprite) se načetly.
    expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(true);
    await expect(page.locator('symbol#i-check-c')).toHaveCount(1);

    // boot.js (externí skript) nastaví tmavé téma před vykreslením i po znovunačtení.
    await page.evaluate(() =>
      localStorage.setItem('onward.theme', JSON.stringify({ state: { preference: 'dark' } })),
    );
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'onward-red-dark');
    await page.evaluate(() => localStorage.removeItem('onward.theme'));

    expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('another site cannot embed the app in a frame (clickjacking) @pwa', async ({ page }) => {
    const refused = page.waitForEvent('console', (message) =>
      message.text().includes("frame-ancestors 'none'"),
    );
    await page.setContent('<iframe src="http://localhost:5175/login" title="cizí rám"></iframe>');
    await refused;
    await expect(page.frameLocator('iframe').getByRole('heading')).toHaveCount(0);
  });
});

/**
 * TS9: změnový požadavek z cizího webu. `127.0.0.1` je pro prohlížeč jiný „site“ než
 * `localhost`; `fetch` s `no-cors` a `text/plain` je „simple request“ bez preflightu, který
 * prohlížeč odešle (jako formulář). API ho podle `Sec-Fetch-Site` odmítne dřív, než čte tělo.
 */
test.describe('TS9 CSRF', () => {
  test('a cross-site request from another page is refused with 403', async ({ page }) => {
    await page.goto('http://127.0.0.1:5174/login');
    const response = page.waitForResponse((r) => r.url().endsWith('/api/auth/login'));
    await page.evaluate(() =>
      fetch('http://localhost:5174/api/auth/login', {
        method: 'POST',
        mode: 'no-cors',
        credentials: 'include',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify({ email: 'e2e@onward.local', password: 'onward-e2e' }),
      }),
    );
    // Bez kontroly by přihlášení prošlo (200) nebo by tělo `text/plain` vrátilo 415.
    expect((await response).status()).toBe(403);
  });
});
