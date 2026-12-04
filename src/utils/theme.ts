import type { AccentColorId, ThemeMode } from '../types/domain';

export const THEME_STORAGE_KEY = 'meguri-theme';
export const ACCENT_STORAGE_KEY = 'meguri-accent';
export const LIGHT_THEME_COLOR = '#f7f6f2';
export const DARK_THEME_COLOR = '#0f1716';

export interface AccentIconPalette {
  /** Top-left bright translucent-feeling gradient stop */
  bgStart: string;
  /** Center vivid gradient stop */
  bgMid: string;
  /** Bottom-right rich gradient stop */
  bgEnd: string;
  /** Secondary motif fill/stroke (e.g. second leaf, wave gradient start) */
  motifTint: string;
  /** Center jewel/accent dot color */
  dotColor: string;
  /** Center ring color for leaf icon */
  centerRing: string;
}

export interface AccentColorOption {
  id: AccentColorId;
  label: string;
  swatch: string;
  swatchLight: string;
  checkDark?: boolean;
  iconPalette: AccentIconPalette;
}

export const ACCENT_COLOR_OPTIONS: readonly AccentColorOption[] = [
  {
    id: 'teal',
    label: 'ミント',
    swatch: '#12b8a5',
    swatchLight: '#6ff2df',
    iconPalette: {
      bgStart: '#63f0dc',
      bgMid: '#12b8a5',
      bgEnd: '#0b8f83',
      motifTint: '#bdfcf1',
      dotColor: '#fff4c2',
      centerRing: '#0d9488',
    },
  },
  {
    id: 'lightgreen',
    label: 'フレッシュ',
    swatch: '#52cc5c',
    swatchLight: '#a6f49e',
    iconPalette: {
      bgStart: '#9ef293',
      bgMid: '#4ec959',
      bgEnd: '#2da349',
      motifTint: '#d6fccf',
      dotColor: '#fff6bf',
      centerRing: '#2f9e44',
    },
  },
  {
    id: 'sky',
    label: 'アクア',
    swatch: '#22c1f1',
    swatchLight: '#91eaff',
    iconPalette: {
      bgStart: '#8ce6ff',
      bgMid: '#22c1f1',
      bgEnd: '#0b8ec7',
      motifTint: '#cef4ff',
      dotColor: '#fff6c4',
      centerRing: '#0c8ec4',
    },
  },
  {
    id: 'blue',
    label: 'クリアブルー',
    swatch: '#4c82fb',
    swatchLight: '#9ec4ff',
    iconPalette: {
      bgStart: '#96c0ff',
      bgMid: '#4c82fb',
      bgEnd: '#325ee0',
      motifTint: '#d1e4ff',
      dotColor: '#fff4c2',
      centerRing: '#3562e3',
    },
  },
  {
    id: 'purple',
    label: 'ラベンダー',
    swatch: '#9468f6',
    swatchLight: '#d0bcff',
    iconPalette: {
      bgStart: '#ccb5ff',
      bgMid: '#9468f6',
      bgEnd: '#6d42d9',
      motifTint: '#e6dbff',
      dotColor: '#fff4c7',
      centerRing: '#7247db',
    },
  },
  {
    id: 'pink',
    label: 'シェルピンク',
    swatch: '#f46ba2',
    swatchLight: '#ffb8d6',
    iconPalette: {
      bgStart: '#ffb5d4',
      bgMid: '#f46ba2',
      bgEnd: '#d94280',
      motifTint: '#ffdbe9',
      dotColor: '#fff5c4',
      centerRing: '#db4684',
    },
  },
  {
    id: 'orange',
    label: 'アプリコット',
    swatch: '#fb8b44',
    swatchLight: '#ffcca1',
    iconPalette: {
      bgStart: '#ffc896',
      bgMid: '#fb8b44',
      bgEnd: '#e06024',
      motifTint: '#ffe3c9',
      dotColor: '#fff9d6',
      centerRing: '#e06224',
    },
  },
  {
    id: 'yellow',
    label: 'シトラス',
    swatch: '#f5c531',
    swatchLight: '#fff099',
    checkDark: true,
    iconPalette: {
      bgStart: '#ffe97d',
      bgMid: '#f5c22c',
      bgEnd: '#dc9812',
      motifTint: '#fff5bf',
      dotColor: '#ffffff',
      centerRing: '#d9920b',
    },
  },
  {
    id: 'slate',
    label: 'アイスグレー',
    swatch: '#6b849e',
    swatchLight: '#bdcfe0',
    iconPalette: {
      bgStart: '#b5c8db',
      bgMid: '#738ca6',
      bgEnd: '#4e657d',
      motifTint: '#dde7f0',
      dotColor: '#fff4c7',
      centerRing: '#526982',
    },
  },
];

const ACCENT_ID_SET = new Set<string>(ACCENT_COLOR_OPTIONS.map((o) => o.id));

export function resolveAccentColor(
  color: AccentColorId | string | undefined,
): AccentColorId {
  if (typeof color === 'string' && ACCENT_ID_SET.has(color)) {
    return color as AccentColorId;
  }
  return 'teal';
}

export function getAccentColorOption(
  color: AccentColorId | string | undefined,
): AccentColorOption {
  const resolved = resolveAccentColor(color);
  return (
    ACCENT_COLOR_OPTIONS.find((opt) => opt.id === resolved) ?? ACCENT_COLOR_OPTIONS[0]
  );
}

export function applyAccentColorToDocument(
  color: AccentColorId = 'teal',
): AccentColorId {
  const resolved = resolveAccentColor(color);

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.accent = resolved;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACCENT_STORAGE_KEY, resolved);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }

  return resolved;
}

export function resolveEffectiveTheme(
  mode: ThemeMode | undefined,
  prefersDark: boolean,
): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDocument(mode: ThemeMode = 'system'): 'light' | 'dark' {
  const effective = resolveEffectiveTheme(mode, getSystemPrefersDark());

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', effective === 'dark');

    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.content = effective === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }

  return effective;
}

export interface AppVersionInfo {
  version: string;
  commit: string;
  buildTime: string;
}

export function getAppVersionInfo(): AppVersionInfo {
  return {
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.2.0',
    commit: typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'dev',
    buildTime: typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : '',
  };
}

/**
 * Checks for a newer Service Worker bundle and reloads if an update is ready.
 */
export async function checkForAppUpdate(): Promise<
  'updated' | 'up-to-date' | 'unsupported'
> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return 'unsupported';
  }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) {
    return 'unsupported';
  }

  await reg.update();
  if (reg.waiting || reg.installing) {
    window.location.reload();
    return 'updated';
  }
  return 'up-to-date';
}
