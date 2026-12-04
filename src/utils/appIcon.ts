import type { AccentColorId, AppIconId } from '../types/domain';
import { getAccentColorOption, resolveAccentColor } from './theme';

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

/**
 * Generates an SVG string for the selected app icon tinted with the selected accent color.
 * Uses a 3-stop luminous gradient + soft translucent highlight for a clear, airy look.
 */
export function buildAppIconSvg(
  id: AppIconId = 'classic',
  accentColor: AccentColorId = 'teal',
): string {
  const resolvedId = resolveAppIconId(id);
  const { iconPalette: p } = getAccentColorOption(resolveAccentColor(accentColor));

  const sharedBgDefs = `
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${p.bgStart}" />
      <stop offset="52%" stop-color="${p.bgMid}" />
      <stop offset="100%" stop-color="${p.bgEnd}" />
    </linearGradient>
    <radialGradient id="sheen" cx="22%" cy="16%" r="72%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34" />
      <stop offset="55%" stop-color="#ffffff" stop-opacity="0.08" />
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0" />
    </radialGradient>`;

  const sharedBgShapes = `
  <rect width="512" height="512" rx="112" fill="url(#bg)" />
  <rect width="512" height="512" rx="112" fill="url(#sheen)" />`;

  if (resolvedId === 'leaf') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${sharedBgDefs}
  </defs>${sharedBgShapes}
  <path d="M 136 250 C 136 146 252 104 360 148 C 350 248 250 286 136 250 Z" fill="#ffffff" fill-opacity="0.96" />
  <path d="M 376 262 C 376 366 260 408 152 364 C 162 264 262 226 376 262 Z" fill="${p.motifTint}" fill-opacity="0.92" />
  <circle cx="256" cy="256" r="24" fill="${p.centerRing}" />
  <circle cx="256" cy="256" r="12" fill="${p.dotColor}" />
</svg>`;
  }

  if (resolvedId === 'wave') {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${sharedBgDefs}
    <linearGradient id="wave" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${p.motifTint}" />
      <stop offset="100%" stop-color="#ffffff" />
    </linearGradient>
  </defs>${sharedBgShapes}
  <path
    d="M 122 344 V 196 C 122 146 196 146 218 196 L 256 286 L 294 196 C 316 146 390 146 390 196 V 344"
    fill="none"
    stroke="url(#wave)"
    stroke-width="46"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <circle cx="256" cy="364" r="22" fill="${p.dotColor}" />
</svg>`;
  }

  // classic
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${sharedBgDefs}
  </defs>${sharedBgShapes}
  <g fill="none" stroke="#ffffff" stroke-opacity="0.96" stroke-width="34" stroke-linecap="round">
    <path d="M 148 224 A 116 116 0 0 1 354 188" />
    <path d="M 364 288 A 116 116 0 0 1 158 324" />
  </g>
  <path
    d="M 358 140 L 368 198 L 310 194"
    fill="none"
    stroke="#ffffff"
    stroke-opacity="0.96"
    stroke-width="32"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d="M 154 372 L 144 314 L 202 318"
    fill="none"
    stroke="#ffffff"
    stroke-opacity="0.96"
    stroke-width="32"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <circle cx="256" cy="256" r="24" fill="${p.dotColor}" />
</svg>`;
}

/** Encodes the themed SVG icon as a safe data URL usable in <img> and <link rel="icon">. */
export function buildAppIconDataUrl(
  id: AppIconId = 'classic',
  accentColor: AccentColorId = 'teal',
): string {
  const svg = buildAppIconSvg(id, accentColor);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function applyAppIconToDocument(
  id: AppIconId = 'classic',
  accentColor: AccentColorId = 'teal',
): AppIconOption {
  const option = getAppIconOption(id);
  const resolvedAccent = resolveAccentColor(accentColor);

  if (typeof document !== 'undefined') {
    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) {
      iconLink.href = buildAppIconDataUrl(option.id, resolvedAccent);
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
