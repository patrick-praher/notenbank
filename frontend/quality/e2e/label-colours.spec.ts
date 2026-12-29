import { expect, test } from '@playwright/test';
import { PAGES } from './data';

test.describe('colours of genres and tags', () => {
  test('a coloured genre shows as a bar beside its pieces', async ({ page }) => {
    await page.goto(PAGES['library']);
    await expect(page.locator('.grid').getByText('Marsch in D')).toBeVisible();
    await expect(page.locator('.colour-bar')).toHaveCount(0);

    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitem', { name: 'Farben für Genres & Tags …' }).click();
    const dialog = page.getByRole('dialog', { name: 'Farben für Genres & Tags' });
    await dialog.getByRole('radio', { name: 'Rot: Marsch' }).click();
    await dialog.getByRole('radio', { name: 'Grün: Volkslied' }).click();
    await expect(dialog.getByRole('radio', { name: 'Rot: Marsch' })).toHaveAttribute('aria-checked', 'true');
    // NFR-2: every swatch can be hit with a finger
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
    await page.addScriptTag({ path: 'quality/touch-targets.js' });
    expect(await page.evaluate(() => (window as unknown as { smallTouchTargets(): string[] }).smallTouchTargets())).toEqual([]);

    const saved = page.waitForRequest((r) => r.url().endsWith('/api/v1/me/preferences') && r.method() === 'PUT');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    expect((await saved).postDataJSON().labelColors).toEqual([
      { kind: 'GENRE', name: 'Marsch', color: 'RED' },
      { kind: 'GENRE', name: 'Volkslied', color: 'GREEN' },
    ]);

    const march = page.locator('.card-wrap').filter({ hasText: 'Marsch in D' }).locator('.colour-bar');
    await expect(march).toHaveCSS('background-color', 'rgb(191, 97, 106)'); // nord11
    await expect(page.locator('.card-wrap').filter({ hasText: 'Walzer in G' }).locator('.colour-bar')).toHaveCount(0);
  });
});
