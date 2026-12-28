import { describe, expect, it } from 'vitest';
import { isWebAddress, nameFromUrl, searchUrl, withPlaceholder } from './search-links';

describe('search links', () => {
  const link = (url: string) => ({ name: 'Site', url });

  it('fills in the words, encoded, everywhere {q} stands', () => {
    expect(searchUrl(link('https://x.org/s?q={q}&t={q}'), ' Hey Jude & Co ')).toBe('https://x.org/s?q=Hey%20Jude%20%26%20Co&t=Hey%20Jude%20%26%20Co');
  });

  it('opens an address without {q} as it is, even without words', () => {
    expect(searchUrl(link('https://x.org/browse'), '')).toBe('https://x.org/browse');
  });

  it('needs words when the address has {q}', () => {
    expect(searchUrl(link('https://x.org/s?q={q}'), '  ')).toBeNull();
  });

  it('accepts only web addresses', () => {
    expect(searchUrl(link('javascript:alert(1)'), 'x')).toBeNull();
    expect(searchUrl(link('ftp://x.org/{q}'), 'x')).toBeNull();
    expect(isWebAddress('https://x.org/a b')).toBe(false);
    expect(isWebAddress('HTTPS://x.org/')).toBe(true);
  });

  it('turns the example word of a copied address into {q}', () => {
    expect(withPlaceholder('https://x.org/search?value=Notenbank&type=300')).toBe('https://x.org/search?value={q}&type=300');
    expect(withPlaceholder('https://x.org/search?value=abc')).toBe('https://x.org/search?value=abc');
    expect(withPlaceholder('https://x.org/{q}/notenbank')).toBe('https://x.org/{q}/notenbank');
  });

  it('names a site after its host', () => {
    expect(nameFromUrl('https://www.tabs.example.org/search?q={q}')).toBe('tabs.example.org');
    expect(nameFromUrl('nonsense')).toBe('');
  });
});
