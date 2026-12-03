import type { AppIconId } from '../types/domain';

export const APP_ICON_STORAGE_KEY = 'meguri-icon';

export interface AppIconOption {
  id: AppIconId;
  label: string;
  description: string;
  svgPath: string;
  png192Path: string;
  appleTouchPath: string;
}

export const APP_ICON_OPTIONS: readonly AppIconOption[] = [
  {
    id: 'classic',
    label: 'スタンダード',
    description: '現行の循環マーク',
    svgPath: './favicon.svg',
    png192Path: './pwa-192x192.png',
    appleTouchPath: './apple-touch-icon-180x180.png',
  },
  {
    id: 'leaf',
    label: '双葉めぐり',
    description: '穏やかな自然モチーフ',
    svgPath: './icon-leaf.svg',
    png192Path: './icon-leaf-192.png',
    appleTouchPath: './icon-leaf-180.png',
  },
  {
    id: 'wave',
    label: 'M ウェーブ',
    description: '頭文字の周期リズム',
    svgPath: './icon-wave.svg',
    png192Path: './icon-wave-192.png',
    appleTouchPath: './icon-wave-180.png',
  },
];

export function resolveAppIconId(id: AppIconId | string | undefined): AppIconId {
  if (id === 'leaf' || id === 'wave' || id === 'classic') {
    return id;
  }
  return 'classic';
}

export function getAppIconOption(id: AppIconId | undefined): AppIconOption {
  const resolved = resolveAppIconId(id);
  return APP_ICON_OPTIONS.find((opt) => opt.id === resolved) ?? APP_ICON_OPTIONS[0];
}

export function applyAppIconToDocument(id: AppIconId = 'classic'): AppIconOption {
  const option = getAppIconOption(id);

  if (typeof document !== 'undefined') {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) {
      iconLink.href = option.svgPath;
    }

    const appleLink = document.querySelector<HTMLLinkElement>(
      'link[rel="apple-touch-icon"]',
    );
    if (appleLink) {
      appleLink.href = option.appleTouchPath;
    }
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(APP_ICON_STORAGE_KEY, option.id);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }

  return option;
}
