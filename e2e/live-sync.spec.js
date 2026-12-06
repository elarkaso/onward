import { expect, test } from '@playwright/test';
import { login } from './helpers.js';

const opened = (page) =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/events' && response.status() === 200;
  });

async function seed(page) {
  const projectId = crypto.randomUUID();
  const sectionId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const project = await page.request.post('/api/projects', {
    data: {
      id: projectId,
      name: 'Živá synchronizace',
      sections: [{ id: sectionId, name: 'Práce' }],
    },
  });
  expect(project.ok()).toBe(true);
  const task = await page.request.post('/api/tasks', {
    data: { id: taskId, title: 'Původní úkol', sectionId },
  });
  expect(task.ok()).toBe(true);
  return { projectId, taskId };
}

async function rename(page, taskId, title) {
  const response = await page.request.patch(`/api/tasks/${taskId}`, { data: { title } });
  expect(response.ok()).toBe(true);
}

test('N18: a second session updates without a focus change and catches up after reconnecting', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page);
  const { projectId, taskId } = await seed(page);
  const otherDevice = await browser.newContext({ baseURL, locale: 'cs-CZ' });
  try {
    const reader = await otherDevice.newPage();
    const connected = opened(reader);
    await login(reader);
    await connected;
    await reader
      .getByRole('navigation', { name: 'Projekty' })
      .getByRole('link', { name: /^Živá synchronizace/ })
      .click();
    await expect(reader).toHaveURL(new RegExp(`/p/${projectId}$`));
    await expect(reader.getByRole('treeitem', { name: 'Původní úkol' })).toBeVisible();

    // Zapisuje druhé zařízení přes API; sledované okno nikam nepřechází ani nedostane fokus znovu.
    await rename(page, taskId, 'Změna na druhém zařízení');
    await expect(reader.getByRole('treeitem', { name: 'Změna na druhém zařízení' })).toBeVisible();

    await otherDevice.setOffline(true);
    await expect(reader.getByRole('status').filter({ hasText: 'Jste offline' })).toBeVisible();
    await rename(page, taskId, 'Změna během výpadku');
    await expect(reader.getByRole('treeitem', { name: 'Změna na druhém zařízení' })).toBeVisible();
    const reconnected = opened(reader);
    await otherDevice.setOffline(false);
    await reconnected;
    await expect(reader.getByRole('treeitem', { name: 'Změna během výpadku' })).toBeVisible();
  } finally {
    await otherDevice.close();
  }
});

test('N18: an idle second session is signed out as soon as the server revokes it', async ({
  page,
  browser,
  baseURL,
}) => {
  await login(page);
  const otherDevice = await browser.newContext({ baseURL, locale: 'cs-CZ' });
  try {
    const reader = await otherDevice.newPage();
    const connected = opened(reader);
    await login(reader);
    await connected;

    const response = await page.request.post('/api/auth/sessions/revoke');
    expect(response.ok()).toBe(true);
    expect((await response.json()).revoked).toBeGreaterThan(0);
    await expect(reader).toHaveURL(/\/login$/);
    await expect(reader.getByText(/^Přihlášení na tomto zařízení bylo ukončeno/)).toBeVisible();
    expect((await page.request.get('/api/auth/me')).ok()).toBe(true);
  } finally {
    await otherDevice.close();
  }
});
