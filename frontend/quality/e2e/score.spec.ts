import { expect, test } from '@playwright/test';
import { mockScore, SCORE } from './score';

test('a MusicXML score is engraved in the production build', async ({ page }) => {
  await mockScore(page);
  await page.goto(`/pieces/${SCORE}/score`);
  await expect(page.getByRole('heading', { name: 'Tonleiter' })).toBeVisible();
  await expect(page.locator('.score svg').first()).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Abspielen' })).toBeEnabled();
});
