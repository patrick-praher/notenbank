import { expect, test } from '@playwright/test';
import { PAGES } from './data';
import { fakePiano, send } from './midi';

test.describe('MIDI piano', () => {
  test('connect, learn the soft pedal and turn pages with it', async ({ page }) => {
    await fakePiano(page);
    await page.goto(PAGES['library']);
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitem', { name: 'MIDI-Klavier …' }).click();
    const dialog = page.getByRole('dialog', { name: 'MIDI-Klavier' });
    await dialog.getByRole('button', { name: 'MIDI einschalten' }).click();
    await expect(dialog.getByText('MIDI ist eingeschaltet')).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'Instrument' })).toBeVisible();
    // NFR-2: every control can be hit with a finger
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running').length)).toBe(0);
    await page.addScriptTag({ path: 'quality/touch-targets.js' });
    expect(await page.evaluate(() => (window as unknown as { smallTouchTargets(): string[] }).smallTouchTargets())).toEqual([]);

    await send(page, [0x90, 60, 90]);
    await expect(dialog.getByText('Taste C4 gedrückt')).toBeVisible();

    await dialog.getByRole('button', { name: 'Festlegen' }).first().click();
    await expect(dialog.getByText('Pedal treten oder Taste drücken …')).toBeVisible();
    await send(page, [0xb0, 67, 127]);
    await expect(dialog.getByText('Leisepedal (Soft)').first()).toBeVisible();
    await send(page, [0xb0, 67, 0]);
    await dialog.getByRole('button', { name: 'Fertig' }).click();

    // the setting stays on this device: the sheet viewer turns with the pedal
    await page.goto(PAGES['sheet']);
    const badge = page.locator('.page-badge');
    await expect(badge).toBeVisible();
    const before = await badge.textContent();
    await send(page, [0xb0, 67, 127]);
    await expect(badge).not.toHaveText(before ?? '');
  });

  test('says so when the browser has no MIDI', async ({ page }) => {
    await page.addInitScript(() => { delete (Navigator.prototype as unknown as Record<string, unknown>)['requestMIDIAccess']; });
    await page.goto(PAGES['library']);
    await page.getByRole('button', { name: 'Einstellungen' }).click();
    await page.getByRole('menuitem', { name: 'MIDI-Klavier …' }).click();
    await page.getByRole('button', { name: 'MIDI einschalten' }).click();
    await expect(page.getByText('Dieser Browser kann kein MIDI.')).toBeVisible();
  });
});
