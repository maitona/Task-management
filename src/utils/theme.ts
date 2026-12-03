import type { AccentColorId, ThemeMode } from '../types/domain';

export const THEME_STORAGE_KEY = 'meguri-theme';
export const ACCENT_STORAGE_KEY = 'meguri-accent';
export const LIGHT_THEME_COLOR = '#f7f6f2';
export const DARK_THEME_COLOR = '#0f1716';

export interface AccentColorOption {
  id: AccentColorId;
  label: string;
  swatch: string;
  checkDark?: boolean;
}

export const ACCENT_COLOR_OPTIONS: readonly AccentColorOption[] = [
  { id: 'teal', label: 'グリーン', swatch: '#0f766e' },
  { id: 'lightgreen', label: 'ライトグリーン', swatch: '#66a80f' },
  { id: 'sky', label: '水色', swatch: '#0ea5e9' },
  { id: 'blue', label: 'ブルー', swatch: '#2563eb' },
  { id: 'purple', label: 'パープル', swatch: '#7c3aed' },
  { id: 'pink', label: 'ピンク', swatch: '#ec4899' },
  { id: 'orange', label: 'オレンジ', swatch: '#f97316' },
  { id: 'yellow', label: '黄色', swatch: '#eab308', checkDark: true },
  { id: 'slate', label: 'モノトーン', swatch: '#475569' },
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
