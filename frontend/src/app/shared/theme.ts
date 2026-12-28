/** Light or dark Nord colours (styles.scss): like the device, or pinned on this device. */
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'notenbank.theme';
const PALETTE_KEY = 'notenbank.palette';

/** calm Nord, or the colourful one with Aurora accents */
export type Palette = 'nord' | 'aurora';
/** browser bar colours: the Nord surface of each mode */
const BAR = { light: '#eceff4', dark: '#2e3440' } as const;

export function readTheme(): Theme {
  let stored: string | null = null;
  try { stored = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

/** Sets the class on <html> the styles switch on, and the browser bar colour. */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.classList.toggle('theme-light', theme === 'light');
  root.classList.toggle('theme-dark', theme === 'dark');
  root.ownerDocument.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    const own = meta.media.includes('dark') ? BAR.dark : BAR.light;
    meta.content = theme === 'system' ? own : BAR[theme];
  });
}

export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch { /* storage blocked: only for this visit */ }
  applyTheme(theme);
}

export function readPalette(): Palette {
  let stored: string | null = null;
  try { stored = localStorage.getItem(PALETTE_KEY); } catch { /* storage blocked */ }
  return stored === 'aurora' ? 'aurora' : 'nord';
}

export function applyPalette(palette: Palette, root: HTMLElement = document.documentElement): void {
  root.classList.toggle('palette-aurora', palette === 'aurora');
}

export function savePalette(palette: Palette): void {
  try {
    if (palette === 'nord') localStorage.removeItem(PALETTE_KEY);
    else localStorage.setItem(PALETTE_KEY, palette);
  } catch { /* storage blocked: only for this visit */ }
  applyPalette(palette);
}

/** Called once before the app starts, so the page does not flash in the other colours. */
export function initTheme(): Theme {
  const theme = readTheme();
  applyTheme(theme);
  applyPalette(readPalette());
  return theme;
}
