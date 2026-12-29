import { SearchLink } from '../api/model/searchLink';

/** The word to search for on a site before copying its address: it becomes {q}. */
export const EXAMPLE_WORD = 'notenbank';

const WEB = /^https?:\/\/\S+$/i;

export function isWebAddress(url: string): boolean {
  return WEB.test(url.trim()) && url.trim().length <= 500;
}

/** Where a link leads for these words, or null if it is not a web address or needs words that are missing. */
export function searchUrl(link: SearchLink, words: string): string | null {
  const url = link.url.trim();
  if (!isWebAddress(url)) return null;
  if (!url.includes('{q}')) return url;
  const q = words.trim();
  return q ? url.split('{q}').join(encodeURIComponent(q)) : null;
}

/** An address copied after searching for EXAMPLE_WORD, with that word turned into {q}. */
export function withPlaceholder(url: string): string {
  const u = url.trim();
  if (u.includes('{q}')) return u;
  const at = u.toLowerCase().lastIndexOf(EXAMPLE_WORD);
  return at < 0 ? u : u.slice(0, at) + '{q}' + u.slice(at + EXAMPLE_WORD.length);
}

/** Name from the address: "https://www.tabs.example.org/x" → "tabs.example.org". */
export function nameFromUrl(url: string): string {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Ready-made sites to add with one tap (#88): MuseScore has MusicXML for the score viewer. */
export const PRESET_LINKS: readonly (SearchLink & { hint: string })[] = [
  { name: 'MuseScore', url: 'https://musescore.com/sheetmusic?text={q}', hint: $localize`MusicXML-Noten (Download mit Konto)` },
];

/** Same site and search, whatever the name */
export function sameLink(a: SearchLink, b: SearchLink): boolean {
  return a.url.trim().toLowerCase() === b.url.trim().toLowerCase();
}
