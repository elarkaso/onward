import { expect, test } from '@playwright/test';
import { MongoClient } from 'mongodb';
import { readMongoUrl } from '../apps/api/src/config.js';
import { scanA11y } from './helpers.js';

/** F1: tarif nastaví správce přes CLI; test ho mění přímo v databázi E2E. */
async function setPlan(email, fields) {
  const client = await new MongoClient(
    readMongoUrl({
      MONGO_URL:
        'mongodb://onward@localhost:27017/onward_e2e?directConnection=true&authSource=admin',
    }),
  ).connect();
  try {
    await client.db().collection('users').updateOne({ email }, { $set: fields });
  } finally {
    await client.close();
  }
}

test('F1: a new account has a paid trial; on Free the account page shows usage and Upcoming explains the locked range', async ({
  page,
}, testInfo) => {
  const email = `tarif-${crypto.randomUUID()}@onward.local`;
  await page.goto('/registrace');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill('nove-dlouhe-heslo');
  await page.getByRole('button', { name: 'Vytvořit účet' }).click();
  await expect(page.getByRole('heading', { name: 'Projekty', level: 1 })).toBeVisible();

  await page.goto('/ucet');
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'Tarif' }) });
  await expect(card).toContainText('Placený, zkušební doba do');

  await setPlan(email, { trialUntil: new Date(Date.now() - 1000) });
  await page.reload();
  await expect(card).toContainText('Free');
  await expect(card).toContainText('Bez živé synchronizace');
  await expect(card.getByText('Projekty', { exact: true })).toBeVisible();
  await scanA11y(page, 'účet s tarifem');
  await page.screenshot({ path: testInfo.outputPath('ucet-free.png'), fullPage: true });

  await page.goto('/nadchazejici');
  const range = page.getByRole('radiogroup', { name: 'Rozsah nadcházejících úkolů' });
  await expect(range.getByRole('radio', { name: '30 dní' })).toBeDisabled();
  await expect(range).toHaveAccessibleDescription(/Tarif Free ukazuje nejvýš 14 dní/);
  await scanA11y(page, 'nadcházející s tarifem Free');
  await page.screenshot({ path: testInfo.outputPath('nadchazejici-free.png') });
});
