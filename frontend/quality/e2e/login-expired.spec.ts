import { expect, test } from '@playwright/test';
import { PAGES } from './data';

const NEW = '00000000-0000-4000-8000-000000000077';

test.describe('the login runs out while typing', () => {
  test('a new song is kept over the login and saved into the piece already created', async ({ page }) => {
    let posts = 0;
    let puts = 0;
    await page.context().route('**/api/v1/pieces', async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      posts++;
      await r.fulfill({ status: 201, json: { id: NEW, title: 'Neues Lied', type: 'CHORD_SHEET', favourite: false, artists: [], composers: [], genres: [], tags: [], instruments: [], files: [] } });
    });
    let saved = '';
    await page.context().route(`**/api/v1/pieces/${NEW}`, (r) => r.fulfill({ json: { id: NEW, title: 'Neues Lied', type: 'CHORD_SHEET', favourite: false, artists: [], composers: [], genres: [], tags: [], instruments: [], files: [] } }));
    await page.context().route(`**/api/v1/pieces/${NEW}/chordsheet`, async (r) => {
      if (r.request().method() === 'GET') return saved ? r.fulfill({ json: { source: saved } }) : r.fulfill({ status: 404 });
      if (r.request().method() !== 'PUT') return r.fallback();
      // the first save finds the session expired (Quarkus answers XHR with 499)
      if (++puts === 1) return r.fulfill({ status: 499 });
      saved = (r.request().postDataJSON() as { source: string }).source;
      await r.fulfill({ json: { source: saved } });
    });
    // the SSO session is still active: the login comes straight back
    await page.context().route('**/api/v1/auth/login?**', (r) =>
      r.fulfill({ status: 302, headers: { location: new URL(r.request().url()).searchParams.get('returnTo')! } }));

    await page.goto(PAGES['editor']);
    await page.getByLabel('Titel').fill('Neues Lied');
    await page.getByLabel('Lied mit Akkorden').fill('G        D\nMorning light on the river');
    await page.getByRole('button', { name: 'Speichern' }).click();

    await expect(page.getByText('Die Anmeldung war abgelaufen')).toBeVisible();
    await expect(page).toHaveURL(/\/chords\/new$/);
    await expect(page.getByLabel('Titel')).toHaveValue('Neues Lied');
    await expect(page.getByLabel('Lied mit Akkorden')).toHaveValue(/Morning light on the river/);

    await page.getByRole('button', { name: 'Speichern' }).click();
    await expect(page).toHaveURL(new RegExp(`/pieces/${NEW}/chords$`));
    expect(posts).toBe(1); // no second piece
    expect(puts).toBe(2);
  });

  test('a draft is only restored where it was typed, and only once', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('test.seeded')) return;
      sessionStorage.setItem('test.seeded', '1');
      sessionStorage.setItem('notenbank.chordDraft', JSON.stringify({ path: '/somewhere/else', text: 'x', title: 'Alt', artist: '' }));
    });
    await page.goto(PAGES['editor']);
    await expect(page.getByLabel('Titel')).toHaveValue('');
    await expect(page.getByText('Die Anmeldung war abgelaufen')).toHaveCount(0);
  });
});
