import { expect, Page, test } from '@playwright/test';
import { mockCatalog } from './catalog';
import { MARCH, PAGES } from './data';

/** Controls that stick out of the screen to the right; scroll rows that are meant to scroll are left out. */
function outside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [...document.querySelectorAll<HTMLElement>('button, a, input, mat-select')]
      .filter((e) => !e.closest('.recent-row, .tools, app-chord-panel .chords, .cdk-overlay-container'))
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > width + 1;
      })
      .map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? e.tagName).trim().slice(0, 40));
  });
}

test.describe('phone', () => {
  const ready: Record<string, (page: Page) => Promise<void>> = {
    library: (p) => expect(p.locator('.grid').getByText('Marsch in D')).toBeVisible(),
    setlists: (p) => expect(p.getByText('Sommerfest')).toBeVisible(),
    setlist: (p) => expect(p.getByText('Walzer in G')).toBeVisible(),
    piece: (p) => expect(p.getByRole('textbox', { name: 'Titel', exact: true })).toHaveValue('Marsch in D'),
    sheet: (p) => expect(p.locator('.page-badge')).toBeVisible(),
    chords: (p) => expect(p.getByText('Über die Wiesen')).toBeVisible(),
    editor: (p) => expect(p.getByLabel('Lied mit Akkorden')).toBeVisible(),
    extract: (p) => expect(p.getByRole('button', { name: 'Seite 3', exact: true })).toBeVisible(),
    find: async (p) => {
      await p.getByLabel('Titel oder Komponist').fill('Abendlied');
      await p.getByRole('button', { name: 'Suchen' }).click();
      await expect(p.getByRole('link', { name: 'Auf IMSLP öffnen' })).toBeVisible();
    },
  };

  for (const [name, path] of Object.entries(PAGES)) {
    test(`${name}: nothing sticks out of the screen`, async ({ page }) => {
      // the catalogue is faked before the page (and its service worker) starts
      if (name === 'find') await mockCatalog(page);
      await page.goto(path);
      await ready[name](page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
      expect(await outside(page)).toEqual([]);
    });
  }

  test('library view, sorting and filters live in a side panel', async ({ page }) => {
    await page.goto(PAGES['library']);
    await expect(page.locator('.grid').getByText('Marsch in D')).toBeVisible();
    // one row of controls: search, the panel and add
    await expect(page.getByRole('button', { name: 'Alle Stücke' })).toBeHidden();
    await expect(page.getByRole('combobox', { name: 'Art' })).toBeHidden();
    await page.getByRole('button', { name: 'Anzeigen & Filter' }).click();
    const panel = page.getByRole('dialog', { name: 'Anzeigen & Filter' });
    await expect(panel).toBeInViewport();
    // it slides in: measure once it is settled
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
    expect(await outside(page)).toEqual([]);
    // NFR-2: everything in the panel can be hit with a finger
    await page.addScriptTag({ path: 'quality/touch-targets.js' });
    expect(await page.evaluate(() => (window as unknown as { smallTouchTargets(): string[] }).smallTouchTargets())).toEqual([]);

    await panel.getByRole('button', { name: 'Favoriten' }).click();
    await expect(panel.getByRole('button', { name: 'Favoriten' })).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: 'Titel' }).first().click();
    await panel.getByRole('combobox', { name: 'Art' }).click();
    await page.getByRole('option').nth(1).click();
    await panel.getByRole('button', { name: 'Liste' }).click();
    await panel.getByRole('button', { name: 'Fertig' }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole('button', { name: 'Anzeigen & Filter (3 aktiv)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Filter Favoriten entfernen' })).toBeVisible();
    await expect(page.locator('.list')).toBeVisible();

    // Escape closes it as well, and "Zurücksetzen" clears everything
    await page.getByRole('button', { name: /Anzeigen & Filter/ }).click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await page.getByRole('button', { name: /Anzeigen & Filter/ }).click();
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'Zurücksetzen' }).click();
    await expect(page.getByRole('button', { name: 'Anzeigen & Filter', exact: true })).toBeVisible();
  });

  test('saving a piece stays reachable', async ({ page }) => {
    await page.goto(`/pieces/${MARCH}`);
    await page.getByRole('textbox', { name: 'Untertitel' }).fill('Trio');
    await expect(page.getByRole('button', { name: 'Speichern' })).toBeInViewport();
  });

  test('viewer tools can be reached by swiping', async ({ page }) => {
    await page.goto(PAGES['sheet']);
    await expect(page.locator('.page-badge')).toBeVisible();
    await page.locator('.stage').click({ position: { x: 206, y: 450 } });
    const settings = page.getByRole('button', { name: 'Pedal & Einstellungen' });
    await settings.scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport();
    await expect(page.getByText('Marsch in D').first()).toBeInViewport();
  });
});
