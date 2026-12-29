import { expect, test } from '@playwright/test';
import { mockCatalog } from './catalog';
import { MARCH, PAGES } from './data';

test.describe('find music', () => {
  test('from the library, search, import a Mutopia piece and link IMSLP', async ({ page }) => {
    await mockCatalog(page);
    await page.goto(PAGES['library']);
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
    await page.getByRole('menuitem', { name: 'Noten finden' }).click();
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

  test('own search sites open in the browser with the words filled in', async ({ page }) => {
    await page.goto(PAGES['find']);
    await page.getByRole('button', { name: 'Eigene Suchseite hinzufügen' }).click();
    const dialog = page.getByRole('dialog');
    // address copied after searching for the example word: the word becomes {q}, the name comes from the site
    await dialog.getByLabel('Adresse').fill('https://www.tabs.example.org/search?value=notenbank&type=chords');
    await dialog.getByLabel('Adresse').blur();
    await expect(dialog.getByLabel('Adresse')).toHaveValue('https://www.tabs.example.org/search?value={q}&type=chords');
    await expect(dialog.getByLabel('Name')).toHaveValue('tabs.example.org');
    await dialog.getByLabel('Name').fill('Tabs');
    await dialog.getByRole('button', { name: 'Speichern' }).click();

    // words needed first
    await expect(page.getByRole('button', { name: 'Auf Tabs suchen' })).toBeDisabled();
    await page.getByLabel('Titel oder Komponist').fill('Hey Jude');
    const link = page.getByRole('link', { name: 'Auf Tabs suchen' });
    await expect(link).toHaveAttribute('href', 'https://www.tabs.example.org/search?value=Hey%20Jude&type=chords');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(page.getByRole('button', { name: 'Suchseiten bearbeiten' })).toBeVisible();
  });

  test('MuseScore can be added with one tap', async ({ page }) => {
    await page.goto(PAGES['find']);
    await page.getByRole('button', { name: 'Eigene Suchseite hinzufügen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'MuseScore hinzufügen' }).click();
    // the empty row is replaced, the suggestion disappears
    await expect(dialog.getByLabel('Adresse')).toHaveValue('https://musescore.com/sheetmusic?text={q}');
    await expect(dialog.getByLabel('Name')).toHaveValue('MuseScore');
    await expect(dialog.getByRole('button', { name: 'MuseScore hinzufügen' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await page.getByLabel('Titel oder Komponist').fill('Chopin Walzer');
    await expect(page.getByRole('link', { name: 'Auf MuseScore suchen' }))
      .toHaveAttribute('href', 'https://musescore.com/sheetmusic?text=Chopin%20Walzer');
  });

  test('a search site needs a web address', async ({ page }) => {
    await page.goto(PAGES['find']);
    await page.getByRole('button', { name: 'Eigene Suchseite hinzufügen' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Adresse').fill('javascript:alert(1)');
    await dialog.getByLabel('Name').fill('Böse');
    await expect(dialog.getByText('Eine Adresse mit https:// am Anfang')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  });
});
