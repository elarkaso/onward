import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createProject, login, scanA11y, toast } from './helpers.js';

test.describe.configure({ mode: 'serial' });

const html = (page) => page.locator('html');
const projectLinks = (page) =>
  page.getByRole('navigation', { name: 'Projekty' }).getByRole('listitem');

test.describe('N1 tmavé téma', () => {
  test('follows the system setting by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await login(page);
    await expect(html(page)).toHaveAttribute('data-theme', 'onward-red-dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html(page)).toHaveAttribute('data-theme', 'onward-red-light');
  });

  test('explicit choice is remembered after reload and passes WCAG AA in dark', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await login(page);
    await page.getByRole('button', { name: 'Vzhled a zkratky' }).click();
    const dialog = page.getByRole('dialog', { name: 'Vzhled a klávesové zkratky' });
    // React Aria má vlastní (vizuálně skrytý) input, klikne se na viditelný segment.
    await dialog.getByText('Tmavé', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Tmavé' })).toBeChecked();
    await expect(html(page)).toHaveAttribute('data-theme', 'onward-red-dark');
    await scanA11y(page, 'D4 dark');
    await dialog.getByRole('button', { name: 'Zavřít' }).click();

    await page.reload();
    // Téma je nastavené už v <head>, před načtením Reactu (žádné probliknutí světlého).
    await expect(html(page)).toHaveAttribute('data-theme', 'onward-red-dark');
    await scanA11y(page, 'S1 dark');
    await page.getByRole('navigation', { name: 'Projekty' }).getByRole('link').nth(1).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await scanA11y(page, 'S2 dark');

    await page.getByRole('button', { name: 'Vzhled a zkratky' }).click();
    await page.getByRole('dialog').getByText('Systém', { exact: true }).click();
    await expect(html(page)).toHaveAttribute('data-theme', 'onward-red-light');
  });
});

test.describe('N2 export a import', () => {
  test('JSONL backup downloads and imports back as copies; undo removes them', async ({ page }) => {
    await login(page);
    const name = 'Projekt pro test zálohy';
    await createProject(page, name);
    // `count()` nečeká: nejdřív musí být seznam projektů v navigaci načtený.
    await expect(projectLinks(page).first()).toBeVisible();
    const before = await projectLinks(page).count();

    await page.getByRole('button', { name: 'Import a export' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import a export' });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Stáhnout zálohu (JSONL)' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^onward-zaloha-\d{4}-\d{2}-\d{2}\.jsonl$/);
    const backupPath = await download.path();
    const buffer = await readFile(backupPath);
    const [header, ...records] = buffer.toString('utf8').trimEnd().split('\n').map(JSON.parse);
    expect(header).toMatchObject({ format: 'onward-backup', version: 1 });
    const projects = records.filter((record) => record.kind === 'project');
    expect(projects).toContainEqual(expect.objectContaining({ name }));

    await dialog.getByLabel('Soubor k importu').setInputFiles({
      name: 'zaloha.jsonl',
      mimeType: 'application/x-ndjson',
      buffer,
    });
    await expect(dialog.getByText(/^Záloha vybrána/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Importovat' }).click();
    await expect(toast(page)).toContainText('Importováno');
    const active = projects.filter((p) => p.status === 'active').length;
    await expect(projectLinks(page)).toHaveCount(before + active);

    await toast(page).getByRole('button', { name: 'Zpět' }).click();
    await expect(projectLinks(page)).toHaveCount(before);
  });

  test('CSV from Todoist becomes a new project; CSV export of it round-trips', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Import a export' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import a export' });
    await dialog.getByLabel('Soubor k importu').setInputFiles('e2e/fixtures/todoist-japonsko.csv');
    await expect(dialog.getByText('Naimportuje se 1 projekt, 2 oddíly a 4 úkoly.')).toBeVisible();
    await dialog.getByLabel('Název nového projektu').fill('Cesta do Japonska');
    await dialog.getByRole('button', { name: 'Importovat' }).click();

    await expect(page.getByRole('heading', { name: 'Cesta do Japonska', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Před cestou', level: 2 })).toBeVisible();
    const letenky = page.getByRole('treeitem', { name: /Koupit letenky/ });
    await expect(letenky.getByText('Vysoká')).toBeVisible();
    await expect(letenky.getByText('0/1')).toBeVisible();

    await page.getByRole('button', { name: 'Akce projektu' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Exportovat do CSV' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('Cesta do Japonska.csv');
    const csv = await readFile(await download.path(), 'utf8');
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('task,Koupit letenky,Praha – Tokio,1,1,2026-12-20,,FALSE');
    expect(csv).toContain('task,Vybrat sedadlo,,4,2,,,FALSE');
    // F2: Todoist nese opakování v DATE („every week“); import z něj udělá opakovaný úkol s termínem.
    expect(csv).toMatch(
      /task,Pojištění,,2,1,\d{4}-\d{2}-\d{2},,FALSE,every week on (mon|tue|wed|thu|fri|sat|sun)/,
    );
  });

  test('an unusable file explains the problem without importing anything', async ({ page }) => {
    await login(page);
    await createProject(page, 'Kontrolní');
    await page.getByRole('button', { name: 'Import a export' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import a export' });
    await dialog.getByLabel('Soubor k importu').setInputFiles({
      name: 'cizi.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"tasks": []}'),
    });
    await expect(dialog.getByRole('alert')).toContainText('není záloha z Onwardu');
    await expect(dialog.getByRole('button', { name: 'Importovat' })).toBeDisabled();
  });
});
