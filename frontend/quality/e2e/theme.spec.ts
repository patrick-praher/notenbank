import { expect, test } from '@playwright/test';
import { PAGES } from './data';

const background = (page: import('@playwright/test').Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('nord theme', () => {
  test('follows the device in light and dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(PAGES['library']);
    await expect.poll(() => background(page)).toBe('rgb(46, 52, 64)'); // nord0
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => background(page)).toBe('rgb(236, 239, 244)'); // nord6
  });

  test('dark mode can be pinned in the settings and stays after a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGES['library']);
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitemradio', { name: 'Dunkel' }).click();
    await expect(page.getByRole('menuitemradio', { name: 'Dunkel' })).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => background(page)).toBe('rgb(46, 52, 64)');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/theme-dark/);
    await expect.poll(() => background(page)).toBe('rgb(46, 52, 64)');
  });

  test('the colourful Nord can be chosen in the settings', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(PAGES['library']);
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitemradio', { name: 'Nord Aurora – bunt' }).click();
    const bar = () => page.evaluate(() => getComputedStyle(document.querySelector('mat-toolbar')!).backgroundColor);
    await expect.poll(bar).toBe('rgb(68, 100, 140)');
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/palette-aurora/);
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitemradio', { name: 'Nord – ruhig' }).click();
    await expect.poll(bar).toBe('rgb(236, 239, 244)');
  });

  test('the logo is the app icon', async ({ page }) => {
    await page.goto(PAGES['library']);
    await expect(page.getByRole('link', { name: 'Notenbank' }).locator('img')).toHaveAttribute('src', 'icons/icon.svg');
  });
});
