import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockScoreXml, SCORE, scoreShown } from './score';

/** quality/scores: built by scripts/score-library/build.mjs, with the bars in playback order */
interface LibraryScore { file: string; title: string; genre: string; notes: string; order: number[]; lengths: number[] }
const DIR = join(__dirname, '../scores');
const LIBRARY: LibraryScore[] = JSON.parse(readFileSync(join(DIR, 'library.json'), 'utf8'));
const TEMPO = 60; // quarter notes per minute: a whole note lasts 4 s
const WHOLE_MS = 4000;
const LEAD_MS = 100; // playback starts 0.1 s after the tap

/**
 * Left and right edge of a bar over all its staves, and its top and bottom. Empty bars in a row are
 * drawn as one multi-bar rest: a bar that is not drawn is part of the drawn one before it.
 */
async function barBox(page: Page, index: number) {
  return page.evaluate((index) => {
    let i = index;
    let boxes: DOMRect[] = [];
    for (; i >= 0 && !boxes.length; i--) boxes = [...document.querySelectorAll(`.score g[id^="osmd-m${i}-"]`)].map((g) => g.getBoundingClientRect());
    if (!boxes.length) return null;
    return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)),
      top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
  }, index);
}

test.describe('score library: playback highlights the bar that is playing', () => {
  for (const score of LIBRARY) {
    test(`${score.title} (${score.notes})`, async ({ page }) => {
      await page.clock.install();
      await mockScoreXml(page, readFileSync(join(DIR, score.file), 'utf8'), TEMPO);
      await page.goto(`/pieces/${SCORE}/score`);
      await scoreShown(page);
      await page.clock.pauseAt(Date.now() + 1000);
      await page.getByRole('button', { name: 'Abspielen' }).click();
      const cursor = page.locator('.score img[id^="cursorImg"]').first();

      let now = 0;
      let start = 0;
      for (const [k, bar] of score.order.entries()) {
        const middle = LEAD_MS + (start + score.lengths[k] / 2) * WHOLE_MS;
        await page.clock.runFor(middle - now);
        now = middle;
        start += score.lengths[k];
        const box = (await barBox(page, bar))!;
        const c = (await cursor.boundingBox())!;
        const x = c.x + c.width / 2;
        expect(x, `bar ${k + 1} of the playback (bar index ${bar}): cursor at x ${x}, bar ${box.left}–${box.right}`)
          .toBeGreaterThanOrEqual(box.left - 2);
        expect(x, `bar ${k + 1} of the playback (bar index ${bar})`).toBeLessThanOrEqual(box.right + 2);
        expect(c.y < box.bottom && c.y + c.height > box.top, `bar ${k + 1}: cursor in the bar's line`).toBe(true);
      }
      // stops at the end
      await page.clock.runFor(LEAD_MS + start * WHOLE_MS + 1500 - now);
      await expect(page.getByRole('button', { name: 'Abspielen' })).toBeVisible();
    });
  }
});
