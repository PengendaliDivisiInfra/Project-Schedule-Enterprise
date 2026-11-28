import {
  EXECUTIVE_THEMES,
  DEFAULT_EXECUTIVE_THEME_ID,
  BOARDROOM_SURFACE_STORAGE_KEY,
  applySurfaceModeToDom,
  getContrastRatio,
  getAutoContrastColor,
  getAutoGradientContrast,
  resolveExecutiveTheme,
  buildCustomGradientTheme,
} from '@/lib/utils/theme-contrast';

describe('Enterprise Luxury Metallic & WCAG Auto Font Contrast Engine', () => {
  test('memiliki 3 tema Luxury Metallic flagship dengan kontras AAA tinggi dan aksen metalik', () => {
    const luxuryThemes = EXECUTIVE_THEMES.filter((t) => t.tier === 'luxury');
    expect(luxuryThemes.length).toBe(3);
    expect(DEFAULT_EXECUTIVE_THEME_ID).toBe('obsidian-gold');

    const obsidianGold = resolveExecutiveTheme('obsidian-gold');
    expect(obsidianGold.preset.metallicAccent).toBe('#e2be67');
    expect(obsidianGold.contrast.textColor).toBe('#ffffff');
    expect(obsidianGold.contrast.contrastRatio).toBeGreaterThanOrEqual(15.0);

    const titanium = resolveExecutiveTheme('midnight-titanium');
    expect(titanium.contrast.textColor).toBe('#ffffff');
    expect(titanium.contrast.contrastRatio).toBeGreaterThanOrEqual(14.0);

    const velvet = resolveExecutiveTheme('imperial-velvet');
    expect(velvet.contrast.textColor).toBe('#ffffff');
    expect(velvet.contrast.contrastRatio).toBeGreaterThanOrEqual(10.0);
  });

  test('memilih teks putih (#ffffff) otomatis untuk degradasi gelap (Executive Indigo & Sovereign Emerald)', () => {
    const indigo = resolveExecutiveTheme('indigo');
    expect(indigo.contrast.textColor).toBe('#ffffff');
    expect(indigo.contrast.isLightBackground).toBe(false);
    expect(indigo.contrast.contrastRatio).toBeGreaterThanOrEqual(4.5);

    const emerald = resolveExecutiveTheme('emerald');
    expect(emerald.contrast.textColor).toBe('#ffffff');
    expect(emerald.contrast.contrastRatio).toBeGreaterThanOrEqual(4.5);
  });

  test('memilih teks gelap (#0f172a) otomatis untuk degradasi cerah (Royal Amber Gold & warna kuning/mint terang)', () => {
    const gold = resolveExecutiveTheme('gold');
    expect(gold.contrast.textColor).toBe('#0f172a');
    expect(gold.contrast.isLightBackground).toBe(true);
    expect(gold.contrast.contrastRatio).toBeGreaterThanOrEqual(7.0);

    expect(getAutoContrastColor('#fde047')).toBe('#0f172a');
    expect(getAutoContrastColor('#1e1b4b')).toBe('#ffffff');
  });

  test('buildCustomGradientTheme membentuk degradasi 3-stop valid dan rasio kontras WCAG akurat', () => {
    const custom = buildCustomGradientTheme('#38bdf8');
    expect(custom.id).toBe('custom');
    expect(custom.from).toMatch(/^#[0-9a-f]{6}$/);
    expect(custom.via).toBe('#38bdf8');
    expect(custom.to).toMatch(/^#[0-9a-f]{6}$/);

    const contrast = getAutoGradientContrast([custom.from, custom.via, custom.to]);
    expect(contrast.contrastRatio).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio('#ffffff', '#000000')).toBe(21);
  });

  test('applySurfaceModeToDom mendukung toggle Boardroom Dark Mode & Executive Light Mode dengan aman', () => {
    expect(BOARDROOM_SURFACE_STORAGE_KEY).toBe('infracontrol_surface_mode_v1');
    expect(applySurfaceModeToDom('dark')).toBe('dark');
    expect(applySurfaceModeToDom('light')).toBe('light');
  });
});
