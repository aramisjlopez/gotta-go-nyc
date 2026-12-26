import { expect, test } from '@playwright/test';

/** 34th Street and Broadway. */
test.use({ geolocation: { latitude: 40.7497, longitude: -73.9878 }, permissions: ['geolocation'] });

test('the app replaces the page that was written ahead', async ({ page }) => {
  for (const path of ['/place/herald-square/', '/add/', '/about/']) {
    await page.goto(`${path}?map=off`);
    await expect(page.locator('.stage')).toBeVisible();
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main')).toHaveCount(1);
  }
});

test('says which one is nearest and how to get there', async ({ page }) => {
  await page.goto('/?map=off');
  await expect(page.getByRole('heading', { name: 'Herald Square' })).toBeVisible();
  await expect(page.getByRole('link', { name: /directions/i }).first()).toHaveAttribute('href', /40\.75/);
});

test('keeps itself on the phone for when there is no signal', async ({ page }) => {
  await page.goto('/?map=off');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
});
