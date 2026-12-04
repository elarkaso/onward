import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y } from './helpers.js';

const row = (page, title) => page.getByRole('treeitem').filter({ hasText: title });

/**
 * Chytne úchyt řádku a táhne myší o `dx`, `dy` (px) v malých krocích, jak by to udělal člověk.
 * Úchyt je vidět jen při najetí na řádek. `beforeDrop` běží těsně před puštěním.
 */
async function drag(page, title, { dx, dy = 0 }, beforeDrop) {
  const source = row(page, title);
  await source.hover();
  const grip = source.locator('> span[aria-hidden="true"]').first();
  const box = await grip.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 6, y, { steps: 3 }); // aktivace (vzdálenost 5 px)
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await beforeDrop?.();
  await page.mouse.up();
}

test.describe('N13 zanoření tažením', () => {
  test('dragging right nests under the row above, dragging left un-nests', async ({ page }) => {
    await login(page);
    await createProject(page, 'Tažení');
    // Po založení projektu je řádek přidání už otevřený.
    const field = page.getByLabel('Název nového úkolu v oddílu Úkoly');
    if (!(await field.isVisible())) {
      await page.getByRole('button', { name: 'Přidat úkol', exact: true }).first().click();
    }
    for (const title of ['Alfa', 'Beta', 'Gama']) {
      await field.fill(title);
      await field.press('Enter');
    }
    await field.press('Escape');
    await expect(row(page, 'Gama')).toBeVisible();

    // Beta na místě o jednu úroveň doprava → první dítě Alfy; čára ukazuje cílovou hloubku.
    await drag(page, 'Beta', { dx: 34 }, async () => {
      const line = await row(page, 'Beta').evaluate((el) => {
        const before = getComputedStyle(el, '::before');
        const after = getComputedStyle(el, '::after');
        return [before.content, before.left, after.content, after.left];
      });
      // čára začíná o 28 px (jedna úroveň) dál než u řádku nejvyšší úrovně (20 px)
      expect(line.filter((v) => v === '48px')).toHaveLength(1);
    });
    await expect(row(page, 'Beta')).toHaveAttribute('aria-level', '2');
    await expect(row(page, 'Alfa')).toHaveAttribute('aria-expanded', 'true');

    // Gama nahoru na spodní polovinu Bety a doprava → dítě Bety (úroveň 3).
    const betaBox = await row(page, 'Beta').boundingBox();
    const gamaBox = await row(page, 'Gama').boundingBox();
    const toBetaBottom = betaBox.y + betaBox.height * 0.75 - (gamaBox.y + gamaBox.height / 2);
    await drag(page, 'Gama', { dx: 2 * 28 + 6, dy: toBetaBottom });
    await expect(row(page, 'Gama')).toHaveAttribute('aria-level', '3');

    // Beta (i s dítětem Gama) doleva → zpátky na nejvyšší úroveň za Alfu.
    await drag(page, 'Beta', { dx: -34 });
    await expect(row(page, 'Beta')).toHaveAttribute('aria-level', '1');
    await expect(row(page, 'Gama')).toHaveAttribute('aria-level', '2');
    const order = await page.getByRole('treeitem').allInnerTexts();
    expect(order.map((text) => text.split('\n')[0].trim())).toEqual(['Alfa', 'Beta', 'Gama']);
    await scanA11y(page, 'po tažení');
  });
});
