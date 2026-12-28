import { applyTheme, readPalette, readTheme, savePalette, saveTheme } from './theme';

describe('theme', () => {
  afterEach(() => {
    localStorage.removeItem('notenbank.theme');
    document.documentElement.classList.remove('theme-light', 'theme-dark');
    document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  });

  it('follows the device unless one is pinned', () => {
    expect(readTheme()).toBe('system');
    saveTheme('dark');
    expect(readTheme()).toBe('dark');
    expect(document.documentElement.classList.contains('theme-dark')).toBe(true);
    saveTheme('system');
    expect(readTheme()).toBe('system');
    expect(document.documentElement.classList.contains('theme-dark')).toBe(false);
  });

  it('colours the browser bar like the chosen mode', () => {
    const light = document.createElement('meta');
    light.name = 'theme-color';
    light.media = '(prefers-color-scheme: light)';
    const dark = document.createElement('meta');
    dark.name = 'theme-color';
    dark.media = '(prefers-color-scheme: dark)';
    document.head.append(light, dark);
    applyTheme('light');
    expect([light.content, dark.content]).toEqual(['#eceff4', '#eceff4']);
    applyTheme('system');
    expect([light.content, dark.content]).toEqual(['#eceff4', '#2e3440']);
  });
});

describe('palette', () => {
  afterEach(() => {
    localStorage.removeItem('notenbank.palette');
    document.documentElement.classList.remove('palette-aurora');
  });

  it('is calm Nord unless the colourful one is chosen', () => {
    expect(readPalette()).toBe('nord');
    savePalette('aurora');
    expect(readPalette()).toBe('aurora');
    expect(document.documentElement.classList.contains('palette-aurora')).toBe(true);
    savePalette('nord');
    expect(document.documentElement.classList.contains('palette-aurora')).toBe(false);
  });
});
