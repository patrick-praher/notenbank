import { expect, test } from '@playwright/test';
import { mockCatalog } from './catalog';
import { MARCH, PAGES } from './data';

test.describe('find music', () => {
  test('from the library, search, import a Mutopia piece and link IMSLP', async ({ page }) => {
    await mockCatalog(page);
    await page.goto(PAGES['library']);
    await page.getByRole('link', { name: 'Noten finden' }).click();
    await expect(page).toHaveURL(/\/find$/);

    await page.getByLabel('Titel oder Komponist').fill('Abendlied');
    await page.getByRole('button', { name: 'Suchen' }).click();
    await expect(page.getByRole('heading', { name: 'Mutopia Project' })).toBeVisible();
    await expect(page.getByText('Public Domain')).toBeVisible();

    const imslp = page.getByRole('link', { name: 'Auf IMSLP öffnen' });
    await expect(imslp).toHaveAttribute('href', 'https://example.org/imslp/abendlied');
    await expect(imslp).toHaveAttribute('target', '_blank');

    const request = page.waitForRequest('**/api/v1/catalog/import');
    await page.getByRole('button', { name: 'Importieren' }).first().click();
    expect((await request).postDataJSON()).toEqual({ source: 'MUTOPIA', id: 'HoffmannG/O3/abendlied' });
    await expect(page.getByText('„Abendlied“ importiert.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'In der Bibliothek' })).toHaveAttribute('href', `/pieces/${MARCH}`);
  });

  test('names a catalogue that does not answer', async ({ page }) => {
    await mockCatalog(page, ['IMSLP']);
    await page.goto(PAGES['find']);
    await page.getByLabel('Titel oder Komponist').fill('Abendlied');
    await page.getByLabel('Titel oder Komponist').press('Enter');
    await expect(page.getByText('IMSLP antwortet gerade nicht')).toBeVisible();
  });
});
