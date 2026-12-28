import type { Page } from '@playwright/test';
import { MARCH } from './data';

/**
 * Answers of the catalogue search and import (invented pieces), so no test reaches Mutopia or IMSLP.
 * Routed on the context: once the service worker runs, it makes the requests, not the page.
 */
export async function mockCatalog(page: Page, failed: string[] = []): Promise<void> {
  await page.context().route(/\/api\/v1\/catalog\/search\?/, (r) => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({
      failedSources: failed,
      results: [
        { source: 'MUTOPIA', id: 'HoffmannG/O3/abendlied', title: 'Abendlied', composer: 'G. Hoffmann',
          details: 'Op. 3 · Guitar · Romantic', licence: 'Public Domain', url: 'https://example.org/abendlied', importable: true },
        { source: 'MUTOPIA', id: 'Anonymous/see', title: 'Seestück mit einem sehr langen Titel für das Orchester und den Chor',
          composer: 'Anonymous', licence: 'Creative Commons Attribution-ShareAlike 4.0', url: 'https://example.org/see', importable: true },
        { source: 'IMSLP', id: 'Abendlied, Op.3 (Hoffmann, Greta)', title: 'Abendlied, Op.3', composer: 'Greta Hoffmann',
          url: 'https://example.org/imslp/abendlied', importable: false },
      ],
    }),
  }));
  await page.context().route('**/api/v1/catalog/import', (r) => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ filename: 'abendlied.pdf', status: 'CREATED', pieceId: MARCH }),
  }));
}
