import { expect, test } from '@playwright/test';
import { PAGES } from './data';
import { Locator, Page } from '@playwright/test';
import { fakePiano, send } from './midi';
import { mockScore, SCORE, scoreShown } from './score';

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

  test('the cursor follows the notes played on the piano in a MusicXML score', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await mockScore(page);
    await page.goto(`/pieces/${SCORE}/score`);
    await expect(page.getByRole('heading', { name: 'Tonleiter' })).toBeVisible();
    await scoreShown(page);

    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    await page.getByRole('menuitemradio', { name: 'Beide Hände' }).click();
    const cursor = page.locator('.score img[id^="cursorImg"]').first();
    await expect(cursor).toBeVisible();
    const x = async () => (await cursor.boundingBox())!.x;
    const start = await x();

    await send(page, [0x90, 61, 80]); // C#: wrong, stays
    await expect(page.locator('.scroller.wrong')).toBeVisible();
    expect(await x()).toBe(start);
    await send(page, [0x90, 60, 80]); // C
    await expect.poll(x).toBeGreaterThan(start);
    const second = await x();
    await send(page, [0x90, 64, 80]); // E: D left out – one note is not enough to skip
    await expect(page.locator('.scroller.wrong')).toBeVisible();
    expect(await x()).toBe(second);
    await send(page, [0x90, 65, 80]); // F: two notes in a row fit, that is the end
    await expect(page.getByText('Bis zum Ende gespielt')).toBeVisible();
  });

  test('follows one hand only', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await mockScore(page, 'piano');
    await page.goto(`/pieces/${SCORE}/score`);
    await scoreShown(page);
    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    await page.getByRole('menuitemradio', { name: 'Linke Hand' }).click();
    await expect(page.locator('.hand-badge')).toHaveText('L');
    const cursor = page.locator('.score img[id^="cursorImg"]').first();
    const x = async () => (await cursor.boundingBox())!.x;
    const start = await x();
    await send(page, [0x90, 60, 80]); // the right hand's C is not followed
    await expect(page.locator('.scroller.wrong')).toBeVisible();
    await send(page, [0x90, 45, 80]); // A2
    await expect.poll(x).toBeGreaterThan(start);
    await send(page, [0x90, 43, 80]); // G2
    await expect(page.getByText('Bis zum Ende gespielt')).toBeVisible();
    // the hand is remembered on this device
    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    expect(await page.evaluate(() => localStorage.getItem('notenbank.followHand'))).toBe('left');
  });

  test('a tap on a bar starts following there', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await mockScore(page, 'bars');
    await page.goto(`/pieces/${SCORE}/score`);
    await scoreShown(page);
    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    await expect(page.getByText('tipp auf einen Takt')).toBeVisible();
    await page.getByRole('menuitemradio', { name: 'Beide Hände' }).click();
    await expect(page.locator('.cdk-overlay-backdrop')).toHaveCount(0);

    const bar3 = page.locator('.score g#osmd-m2-0');
    await tapMiddle(page, bar3);
    await expect(page.getByText('Weiter ab Takt 3')).toBeVisible();
    const cursor = page.locator('.score img[id^="cursorImg"]').first();
    const box = (await bar3.boundingBox())!;
    expect((await cursor.boundingBox())!.x).toBeGreaterThan(box.x);

    await send(page, [0x90, 76, 80]); // E5, the first note of bar 3: counts at once
    await expect(page.locator('.scroller.wrong')).toHaveCount(0);
    for (const n of [77, 79, 81]) await send(page, [0x90, n, 80]);
    await expect(page.getByText('Bis zum Ende gespielt')).toBeVisible();
  });

  test('the bar can also be typed in (keyboard)', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await mockScore(page, 'bars');
    await page.goto(`/pieces/${SCORE}/score`);
    await scoreShown(page);
    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    await page.getByRole('menuitemradio', { name: 'Beide Hände' }).click();
    await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
    await page.getByRole('menuitem', { name: 'Ab Takt …' }).click();
    await page.getByRole('dialog').getByLabel('Takt').fill('2');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Weiter ab Takt 2')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    for (const n of [67, 69, 71, 72, 76, 77, 79, 81]) await send(page, [0x90, n, 80]); // bars 2 and 3
    await expect(page.getByText('Bis zum Ende gespielt')).toBeVisible();
  });

  test('the cursor covers grace notes with their main note; they may be left out', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await mockScore(page, 'grace');
    await page.goto(`/pieces/${SCORE}/score`);
    await scoreShown(page);
    const cursor = page.locator('.score img[id^="cursorImg"]').first();
    for (const graces of [[], [76, 77]]) {
      await page.getByRole('button', { name: 'Mitspielen mit dem MIDI-Klavier' }).click();
      await page.getByRole('menuitemradio', { name: 'Beide Hände' }).click();
      await expect(page.locator('.cdk-overlay-backdrop')).toHaveCount(0);
      const plain = (await cursor.boundingBox())!;
      await send(page, [0x90, 72, 80]); // C
      await send(page, [0x90, 74, 80]); // D: the cursor goes on to E and its grace notes
      await expect(page.locator('.scroller.wrong')).toHaveCount(0);
      await expect.poll(async () => (await cursor.boundingBox())!.width).toBeGreaterThan(plain.width * 1.3);
      const wide = (await cursor.boundingBox())!;
      const firstGrace = (await page.locator('.score g.vf-modifiers g.vf-stavenote').first().boundingBox())!;
      expect(wide.x).toBeLessThanOrEqual(firstGrace.x);
      for (const n of [...graces, 76, 72]) await send(page, [0x90, n, 80]);
      await expect(page.locator('.scroller.wrong')).toHaveCount(0);
      await expect(page.getByText('Bis zum Ende gespielt')).toBeVisible();
      await expect(page.getByText('Bis zum Ende gespielt')).toHaveCount(0, { timeout: 6000 });
    }
  });

  test('a tap does nothing while not following', async ({ page }) => {
    await mockScore(page, 'bars');
    await page.goto(`/pieces/${SCORE}/score`);
    await scoreShown(page);
    await tapMiddle(page, page.locator('.score g#osmd-m2-0'));
    await expect(page.getByText('Weiter ab Takt')).toHaveCount(0);
  });

  test('a chord sheet shows the chord held on the piano and whether the song has it', async ({ page }) => {
    await fakePiano(page);
    await page.addInitScript(() => localStorage.setItem('notenbank.midi', JSON.stringify({ enabled: true, input: null, turn: { next: null, prev: null } })));
    await page.goto(PAGES['chords']);
    await expect(page.getByText('Über die Wiesen')).toBeVisible();
    const card = page.locator('app-held-chord');

    for (const n of [48, 64, 67]) await send(page, [0x90, n, 80]); // C E G
    await expect(card.getByText('C', { exact: true })).toBeVisible();
    await expect(card.getByText('im Lied')).toBeVisible();
    await expect(card.getByRole('img', { name: 'Klavier C: C3 E4 G4' })).toBeVisible();
    for (const n of [48, 64, 67]) await send(page, [0x80, n, 0]);

    for (const n of [58, 62, 65]) await send(page, [0x90, n, 80]); // Bb D F
    await expect(card.getByText('A#', { exact: true })).toBeVisible();
    await expect(card.getByText('nicht im Lied')).toBeVisible();
    for (const n of [58, 62, 65]) await send(page, [0x80, n, 0]);
    await expect(card.locator('.card')).toHaveCount(0, { timeout: 5000 }); // gone a moment after letting go
  });
});

/** a tap where a bar is drawn (an SVG group has no box of its own to click) */
async function tapMiddle(page: Page, target: Locator): Promise<void> {
  const b = (await target.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
