import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { E2E_USER } from './global-setup.js';

/** Přihlásí testovací účet. */
export async function login(page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(E2E_USER.email);
  await page.getByLabel('Heslo').fill(E2E_USER.password);
  await page.getByLabel('Heslo').press('Enter');
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();
}

/** Založí projekt přes D1 a počká na S2. */
export async function createProject(page, name) {
  await page.getByRole('button', { name: 'Nový projekt' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Název projektu').fill(name);
  await dialog.getByLabel('Název projektu').press('Enter');
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** axe: žádné porušení WCAG 2.2 A/AA na aktuální stránce. */
export async function scanA11y(page, label) {
  // Během animace otevírání (React Aria `data-entering`) jsou barvy smíchané s pozadím.
  await expect(page.locator('[data-entering]')).toHaveCount(0);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    result.violations.map(
      (v) =>
        `${label}: ${v.id} ${v.nodes.map((n) => `${n.target.join(' ')} ${n.failureSummary}`).join(' | ')}`,
    ),
  ).toEqual([]);
}

/** Toast (oznámení) aplikace. dnd-kit má vlastní `role=status`, proto podle jména. */
export const toast = (page) => page.getByRole('status', { name: 'Oznámení' });
