import { expect, test } from '@playwright/test';
import { MARCH, MARCH_FILE, PAGES } from './data';

/** The viewer names why sheet music does not open, instead of one general message. */
test.describe('viewer errors', () => {
  const file = `**/api/v1/pieces/${MARCH}/files/${MARCH_FILE}`;

  test('expired login', async ({ page }) => {
    await page.route(file, (r) => r.fulfill({ status: 401, body: '' }));
    await page.goto(PAGES['sheet']);
    await expect(page.getByText('Die Anmeldung ist abgelaufen')).toBeVisible();
    await expect(page.getByText('HTTP 401')).toBeVisible();
  });

  test('login page instead of the file', async ({ page }) => {
    await page.route(file, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Login</html>' }));
    await page.goto(PAGES['sheet']);
    await expect(page.getByText('Die Anmeldung ist abgelaufen')).toBeVisible();
  });

  test('damaged PDF', async ({ page }) => {
    await page.route(file, (r) => r.fulfill({ status: 200, contentType: 'application/pdf', body: 'not a pdf at all' }));
    await page.goto(PAGES['sheet']);
    await expect(page.getByText('Die PDF ist beschädigt')).toBeVisible();
  });

  test('file missing on the server', async ({ page }) => {
    await page.route(file, (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto(PAGES['sheet']);
    await expect(page.getByText('Die Datei wurde auf dem Server nicht gefunden')).toBeVisible();
  });
});
