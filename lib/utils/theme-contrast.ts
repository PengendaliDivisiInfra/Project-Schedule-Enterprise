// lib/utils/theme-contrast.ts
// Enterprise Adaptive Theme Engine: Luxury Metallic Collection + Executive Gradients + Auto Warna Font (WCAG 2.1 AA/AAA)

export interface ExecutiveThemePreset {
  id: string;
  name: string;
  subtitle: string;
  tier: 'luxury' | 'executive';
  from: string;
  via: string;
  to: string;
  accent: string;
  metallicAccent: string;
  metallicBorder: string;
  softBg: string;
  softBorder: string;
  glow: string;
}

export interface AutoContrastPalette {
  textColor: '#ffffff' | '#0f172a';
  mutedTextColor: string;
  badgeBg: string;
  badgeBorder: string;
  contrastRatio: number;
  isLightBackground: boolean;
}

export const EXECUTIVE_THEME_STORAGE_KEY = 'infracontrol_executive_theme_v1';
export const EXECUTIVE_CUSTOM_HEX_STORAGE_KEY = 'infracontrol_custom_brand_hex_v1';
export const DEFAULT_EXECUTIVE_THEME_ID = 'obsidian-gold';
export const BOARDROOM_SURFACE_STORAGE_KEY = 'infracontrol_surface_mode_v1';

export type SurfaceMode = 'light' | 'dark';

export const EXECUTIVE_THEMES: ExecutiveThemePreset[] = [
  // === LUXURY METALLIC COLLECTION (BOARDROOM & C-SUITE) ===
  {
    id: 'obsidian-gold',
    name: 'Obsidian Champagne Gold',
    subtitle: 'Quiet Luxury • Boardroom Flagship',
    tier: 'luxury',
    from: '#090d16',
    via: '#141c2f',
    to: '#26221a',
    accent: '#b48a2c',
    metallicAccent: '#e2be67',
    metallicBorder: 'rgba(226, 190, 103, 0.36)',
    softBg: 'rgba(180, 138, 44, 0.10)',
    softBorder: 'rgba(180, 138, 44, 0.30)',
    glow: 'rgba(212, 175, 55, 0.32)',
  },
  {
    id: 'midnight-titanium',
    name: 'Midnight Titanium',
    subtitle: 'Architectural Slate • Platinum Edge',
    tier: 'luxury',
    from: '#0b1120',
    via: '#1e293b',
    to: '#334155',
    accent: '#0284c7',
    metallicAccent: '#7dd3fc',
    metallicBorder: 'rgba(148, 163, 184, 0.34)',
    softBg: 'rgba(14, 165, 233, 0.09)',
    softBorder: 'rgba(56, 189, 248, 0.28)',
    glow: 'rgba(56, 189, 248, 0.30)',
  },
  {
    id: 'imperial-velvet',
    name: 'Imperial Emerald Velvet',
    subtitle: 'Private Banking • Forest & Gold',
    tier: 'luxury',
    from: '#042322',
    via: '#064e3b',
    to: '#0f5c54',
    accent: '#059669',
    metallicAccent: '#e5c158',
    metallicBorder: 'rgba(229, 193, 88, 0.34)',
    softBg: 'rgba(5, 150, 105, 0.09)',
    softBorder: 'rgba(5, 150, 105, 0.28)',
    glow: 'rgba(16, 185, 129, 0.34)',
  },

  // === EXECUTIVE GRADIENT COLLECTION ===
  {
    id: 'indigo',
    name: 'Executive Indigo',
    subtitle: 'Deep Indigo • Royal Blue',
    tier: 'executive',
    from: '#312e81',
    via: '#4f46e5',
    to: '#0284c7',
    accent: '#4f46e5',
    metallicAccent: '#a5b4fc',
    metallicBorder: 'rgba(165, 180, 252, 0.30)',
    softBg: 'rgba(79, 70, 229, 0.08)',
    softBorder: 'rgba(79, 70, 229, 0.24)',
    glow: 'rgba(79, 70, 229, 0.45)',
  },
  {
    id: 'emerald',
    name: 'Sovereign Emerald',
    subtitle: 'Forest • Teal Prestige',
    tier: 'executive',
    from: '#064e3b',
    via: '#059669',
    to: '#0d9488',
    accent: '#059669',
    metallicAccent: '#6ee7b7',
    metallicBorder: 'rgba(110, 231, 183, 0.30)',
    softBg: 'rgba(5, 150, 105, 0.08)',
    softBorder: 'rgba(5, 150, 105, 0.25)',
    glow: 'rgba(5, 150, 105, 0.42)',
  },
  {
    id: 'sapphire',
    name: 'Ocean Sapphire',
    subtitle: 'Navy • Azure Cyan',
    tier: 'executive',
    from: '#0c4a6e',
    via: '#0284c7',
    to: '#06b6d4',
    accent: '#0284c7',
    metallicAccent: '#7dd3fc',
    metallicBorder: 'rgba(125, 211, 252, 0.30)',
    softBg: 'rgba(2, 132, 199, 0.08)',
    softBorder: 'rgba(2, 132, 199, 0.25)',
    glow: 'rgba(2, 132, 199, 0.42)',
  },
  {
    id: 'gold',
    name: 'Royal Amber Gold',
    subtitle: 'Gold • Auto Dark Font',
    tier: 'executive',
    from: '#f59e0b',
    via: '#fbbf24',
    to: '#fde047',
    accent: '#d97706',
    metallicAccent: '#92400e',
    metallicBorder: 'rgba(146, 64, 14, 0.28)',
    softBg: 'rgba(245, 158, 11, 0.12)',
    softBorder: 'rgba(217, 119, 6, 0.30)',
    glow: 'rgba(245, 158, 11, 0.45)',
  },
  {
    id: 'crimson',
    name: 'Corporate Crimson',
    subtitle: 'Burgundy • Executive Rose',
    tier: 'executive',
    from: '#881337',
    via: '#e11d48',
    to: '#ea580c',
    accent: '#e11d48',
    metallicAccent: '#fda4af',
    metallicBorder: 'rgba(253, 164, 175, 0.30)',
    softBg: 'rgba(225, 29, 72, 0.08)',
    softBorder: 'rgba(225, 29, 72, 0.24)',
    glow: 'rgba(225, 29, 72, 0.42)',
  },
];

export function normalizeHex(hex: string): string {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return (
      '#' +
      clean
        .split('')
        .map((c) => c + c)
        .join('')
        .toLowerCase()
    );
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return '#' + clean.toLowerCase();
  }
  return '#4f46e5';
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const full = normalizeHex(hex).slice(1);
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Menghitung Relative Luminance sesuai standar W3C WCAG 2.1.
 */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Menghitung rasio kontras WCAG 2.1 antara dua warna HEX (rentang 1.0 - 21.0).
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Menentukan Auto Warna Font paling optimal (#ffffff atau #0f172a) berdasarkan kontras WCAG
 * terhadap satu warna latar atau rata-rata beberapa stop warna degradasi.
 */
export function getAutoGradientContrast(hexStops: string[]): AutoContrastPalette {
  const stops = Array.isArray(hexStops) && hexStops.length > 0 ? hexStops : ['#090d16'];
  const rgbs = stops.map(hexToRgb);
  const avgHex = rgbToHex(
    rgbs.reduce((s, c) => s + c.r, 0) / rgbs.length,
    rgbs.reduce((s, c) => s + c.g, 0) / rgbs.length,
    rgbs.reduce((s, c) => s + c.b, 0) / rgbs.length
  );

  const whiteContrast = getContrastRatio(avgHex, '#ffffff');
  const darkContrast = getContrastRatio(avgHex, '#0f172a');
  const useDarkText = darkContrast > whiteContrast;

  return {
    textColor: useDarkText ? '#0f172a' : '#ffffff',
    mutedTextColor: useDarkText ? 'rgba(15, 23, 42, 0.76)' : 'rgba(248, 250, 252, 0.80)',
    badgeBg: useDarkText ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.12)',
    badgeBorder: useDarkText ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.22)',
    contrastRatio: Math.max(whiteContrast, darkContrast),
    isLightBackground: useDarkText,
  };
}

export function getAutoContrastColor(bgHex: string): '#ffffff' | '#0f172a' {
  return getAutoGradientContrast([bgHex]).textColor;
}

/**
 * Membuat preset degradasi 3-stop harmonis dari 1 warna HEX pilihan pengguna.
 */
export function buildCustomGradientTheme(baseHex: string): ExecutiveThemePreset {
  const norm = normalizeHex(baseHex);
  const { r, g, b } = hexToRgb(norm);
  const darker = rgbToHex(r * 0.68, g * 0.68, b * 0.78);
  const lighter = rgbToHex(r + (255 - r) * 0.22, g + (255 - g) * 0.22, b + (255 - b) * 0.18);
  return {
    id: 'custom',
    name: 'Custom Brand',
    subtitle: norm.toUpperCase(),
    tier: 'executive',
    from: darker,
    via: norm,
    to: lighter,
    accent: norm,
    metallicAccent: lighter,
    metallicBorder: `rgba(${r}, ${g}, ${b}, 0.34)`,
    softBg: `rgba(${r}, ${g}, ${b}, 0.10)`,
    softBorder: `rgba(${r}, ${g}, ${b}, 0.28)`,
    glow: `rgba(${r}, ${g}, ${b}, 0.42)`,
  };
}

export function resolveExecutiveTheme(
  themeId?: string | null,
  customHex?: string | null
): { preset: ExecutiveThemePreset; contrast: AutoContrastPalette } {
  if (themeId === 'custom' && customHex) {
    const preset = buildCustomGradientTheme(customHex);
    const contrast = getAutoGradientContrast([preset.from, preset.via, preset.to]);
    return { preset, contrast };
  }
  const preset =
    EXECUTIVE_THEMES.find((t) => t.id === themeId) || EXECUTIVE_THEMES[0];
  const contrast = getAutoGradientContrast([preset.from, preset.via, preset.to]);
  return { preset, contrast };
}

/**
 * Menerapkan CSS Variables Degradasi Warna, Aksen Metalik & Auto Warna Font ke dokumen aktif secara instan.
 */
export function applyExecutiveThemeToDom(themeId: string, customHex?: string): {
  preset: ExecutiveThemePreset;
  contrast: AutoContrastPalette;
} {
  const resolved = resolveExecutiveTheme(themeId, customHex);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    const { preset, contrast } = resolved;
    root.style.setProperty('--brand-from', preset.from);
    root.style.setProperty('--brand-via', preset.via);
    root.style.setProperty('--brand-to', preset.to);
    root.style.setProperty(
      '--brand-gradient',
      `linear-gradient(135deg, ${preset.from} 0%, ${preset.via} 52%, ${preset.to} 100%)`
    );
    root.style.setProperty('--brand-accent', preset.accent);
    root.style.setProperty('--brand-metallic-accent', preset.metallicAccent);
    root.style.setProperty('--brand-metallic-border', preset.metallicBorder);
    root.style.setProperty('--brand-soft-bg', preset.softBg);
    root.style.setProperty('--brand-soft-border', preset.softBorder);
    root.style.setProperty('--brand-glow', preset.glow);
    root.style.setProperty('--brand-on-primary', contrast.textColor);
    root.style.setProperty('--brand-on-primary-muted', contrast.mutedTextColor);
    root.style.setProperty('--brand-badge-bg', contrast.badgeBg);
    root.style.setProperty('--brand-badge-border', contrast.badgeBorder);
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(EXECUTIVE_THEME_STORAGE_KEY, resolved.preset.id);
      if (resolved.preset.id === 'custom' && customHex) {
        localStorage.setItem(EXECUTIVE_CUSTOM_HEX_STORAGE_KEY, normalizeHex(customHex));
      }
    } catch {}
  }
  return resolved;
}
/**
 * Menerapkan mode permukaan antarmuka ('light' Executive Ivory atau 'dark' Boardroom Midnight).
 * Mode cetak (@media print) selalu dipaksa tetap kertas putih bersih.
 */
export function applySurfaceModeToDom(mode: SurfaceMode): SurfaceMode {
  const safeMode: SurfaceMode = mode === 'dark' ? 'dark' : 'light';
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (safeMode === 'dark') {
      root.classList.add('boardroom-dark', 'dark');
    } else {
      root.classList.remove('boardroom-dark', 'dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', safeMode === 'dark' ? '#070b14' : '#0f172a');
    }
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(BOARDROOM_SURFACE_STORAGE_KEY, safeMode);
    } catch {}
  }
  return safeMode;
}

export function getStoredSurfaceMode(): SurfaceMode {
  if (typeof window === 'undefined') return 'light';
  try {
    return localStorage.getItem(BOARDROOM_SURFACE_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
