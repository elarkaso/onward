import { expect, test } from '@playwright/test';
import { login, scanA11y, toast } from './helpers.js';

async function project(page, name, sectionNames) {
  const id = crypto.randomUUID();
  const sections = sectionNames.map((name) => ({ id: crypto.randomUUID(), name }));
  const response = await page.request.post('/api/projects', { data: { id, name, sections } });
  expect(response.ok()).toBe(true);
  return { id, name, sections };
}

async function openMoveDialog(page, source, title) {
  const id = crypto.randomUUID();
  const response = await page.request.post('/api/tasks', {
    data: { id, title, sectionId: source.sections[0].id },
  });
  expect(response.ok()).toBe(true);
  await page.goto(`/p/${source.id}`);
  const row = page.getByRole('treeitem', { name: title });
  await row.press('m');
  const dialog = page.getByRole('dialog', { name: 'Přesunout do…' });
  const search = dialog.getByRole('combobox');
  await expect(search).toBeFocused();
  return { id, dialog, search };
}

async function expectInSection(page, projectId, taskId, sectionId) {
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/projects/${projectId}`);
      return (await response.json()).tasks.find(({ _id }) => _id === taskId)?.sectionId;
    })
    .toBe(sectionId);
}

test('N21: the current project comes first even when searching for two matching section names', async ({
  page,
}) => {
  await login(page);
  const other = await project(page, 'Jiný projekt', ['Backlog']);
  const source = await project(page, 'Můj třídicí projekt', ['Příjem', 'Backlog']);
  const { id, dialog, search } = await openMoveDialog(page, source, 'Roztřídit požadavky');
  const groups = dialog.getByRole('listbox').getByRole('group');
  await expect(groups.first()).toHaveAccessibleName(source.name);
  await expect(
    groups.first().getByRole('option', { name: 'Příjem (aktuální oddíl)' }),
  ).toBeDisabled();

  await search.fill('backlog');
  await expect(groups.first()).toHaveAccessibleName(source.name);
  await expect(
    dialog.getByRole('group', { name: other.name }).getByRole('option', { name: 'Backlog' }),
  ).toBeVisible();
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await expectInSection(page, source.id, id, source.sections[0].id);
  await scanA11y(page, 'N21: výběr cílového oddílu');

  await search.press('ArrowDown');
  await expect(groups.first().getByRole('option', { name: 'Backlog' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await search.press('Enter');
  await expect(toast(page)).toContainText('Přesunuto do Backlog');
  await expectInSection(page, source.id, id, source.sections[1].id);
});

test('N21: a project with no other section requires explicit selection of another project', async ({
  page,
}) => {
  await login(page);
  const other = await project(page, 'Převzetí požadavků', ['Backlog']);
  const source = await project(page, 'Samostatný zdroj', ['Backlog']);
  const { id, dialog, search } = await openMoveDialog(page, source, 'Předat požadavek');
  await search.fill(source.name);
  await expect(dialog.getByRole('option', { name: 'Backlog (aktuální oddíl)' })).toBeDisabled();
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(dialog).toBeVisible();

  await search.fill('Backlog');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await expectInSection(page, source.id, id, source.sections[0].id);

  // V předchozím testu také zůstal projekt s Backlogem; zvolíme cílovou skupinu podle názvu.
  await search.fill(other.name);
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(toast(page)).toContainText('Přesunuto do Backlog');
  await expectInSection(page, other.id, id, other.sections[0].id);
});
