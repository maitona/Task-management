import { describe, expect, it } from 'vitest';
import {
  BACKUP_APP_ID,
  BACKUP_VERSION,
  parseAndValidateBackup,
  serializeBackup,
} from '../db/backup';
import { DEFAULT_SETTINGS } from '../db/defaults';
import {
  APP_ICON_OPTIONS,
  buildAppIconDataUrl,
  buildAppIconSvg,
  getAppIconOption,
  resolveAppIconId,
} from './appIcon';
import {
  ACCENT_COLOR_OPTIONS,
  getAccentColorOption,
  getAppVersionInfo,
  resolveAccentColor,
  resolveEffectiveTheme,
} from './theme';

describe('theme & app version utilities', () => {
  it('resolves effective theme from user preference and system dark mode', () => {
    expect(resolveEffectiveTheme('light', true)).toBe('light');
    expect(resolveEffectiveTheme('light', false)).toBe('light');
    expect(resolveEffectiveTheme('dark', false)).toBe('dark');
    expect(resolveEffectiveTheme('dark', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', true)).toBe('dark');
    expect(resolveEffectiveTheme('system', false)).toBe('light');
    expect(resolveEffectiveTheme(undefined, true)).toBe('dark');
  });

  it('returns app version info with non-empty version string', () => {
    const info = getAppVersionInfo();
    expect(info.version.length).toBeGreaterThan(0);
    expect(info.commit.length).toBeGreaterThan(0);
  });

  it('round-trips theme setting in JSON backup and defaults legacy backups to system', () => {
    const rawDark = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [],
        tasks: [],
        settings: { ...DEFAULT_SETTINGS, theme: 'dark' },
      },
    });
    const parsedDark = parseAndValidateBackup(rawDark);
    expect(parsedDark.ok).toBe(true);
    if (parsedDark.ok) {
      expect(parsedDark.backup.data.settings.theme).toBe('dark');
    }

    // Legacy backup without `theme` field
    const legacySettings = { ...DEFAULT_SETTINGS };
    delete legacySettings.theme;
    const rawLegacy = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [],
        tasks: [],
        settings: legacySettings,
      },
    });
    const parsedLegacy = parseAndValidateBackup(rawLegacy);
    expect(parsedLegacy.ok).toBe(true);
    if (parsedLegacy.ok) {
      expect(parsedLegacy.backup.data.settings.theme).toBe('system');
      expect(parsedLegacy.backup.data.settings.appIcon).toBe('classic');
    }
  });

  it('resolves selectable app icons (classic / leaf / wave) and validates in backup', () => {
    expect(APP_ICON_OPTIONS.map((o) => o.id)).toEqual(['classic', 'leaf', 'wave']);
    expect(resolveAppIconId(undefined)).toBe('classic');
    expect(resolveAppIconId('leaf')).toBe('leaf');
    expect(resolveAppIconId('wave')).toBe('wave');
    expect(getAppIconOption('leaf').svgPath).toBe('./icon-leaf.svg');
    expect(getAppIconOption('wave').png192Path).toBe('./icon-wave-192.png');

    const rawWave = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [],
        tasks: [],
        settings: { ...DEFAULT_SETTINGS, appIcon: 'wave' },
      },
    });
    const parsedWave = parseAndValidateBackup(rawWave);
    expect(parsedWave.ok).toBe(true);
    if (parsedWave.ok) {
      expect(parsedWave.backup.data.settings.appIcon).toBe('wave');
    }
  });

  it('resolves all 9 accent colors and validates them in JSON backup', () => {
    expect(ACCENT_COLOR_OPTIONS.map((o) => o.id)).toEqual([
      'teal',
      'lightgreen',
      'sky',
      'blue',
      'purple',
      'pink',
      'orange',
      'yellow',
      'slate',
    ]);
    expect(resolveAccentColor(undefined)).toBe('teal');
    expect(resolveAccentColor('unknown')).toBe('teal');
    expect(resolveAccentColor('sky')).toBe('sky');
    expect(resolveAccentColor('yellow')).toBe('yellow');
    expect(resolveAccentColor('lightgreen')).toBe('lightgreen');

    const rawSky = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [],
        tasks: [],
        settings: { ...DEFAULT_SETTINGS, accentColor: 'sky' },
      },
    });
    const parsedSky = parseAndValidateBackup(rawSky);
    expect(parsedSky.ok).toBe(true);
    if (parsedSky.ok) {
      expect(parsedSky.backup.data.settings.accentColor).toBe('sky');
    }

    // Legacy backup without accentColor defaults to teal
    const legacySettings = { ...DEFAULT_SETTINGS };
    delete legacySettings.accentColor;
    const rawLegacy = serializeBackup({
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: '2026-12-03T00:00:00.000Z',
      data: {
        genres: [],
        tasks: [],
        settings: legacySettings,
      },
    });
    const parsedLegacy = parseAndValidateBackup(rawLegacy);
    expect(parsedLegacy.ok).toBe(true);
    if (parsedLegacy.ok) {
      expect(parsedLegacy.backup.data.settings.accentColor).toBe('teal');
    }
  });

  it('generates themed SVG icons and data URLs reflecting all 3 icons x 9 accent colors', () => {
    for (const iconOpt of APP_ICON_OPTIONS) {
      for (const accentOpt of ACCENT_COLOR_OPTIONS) {
        const svg = buildAppIconSvg(iconOpt.id, accentOpt.id);
        expect(svg).toContain('<svg ');
        expect(svg).toContain(accentOpt.iconPalette.bgStart);
        expect(svg).toContain(accentOpt.iconPalette.bgMid);
        expect(svg).toContain(accentOpt.iconPalette.bgEnd);

        const dataUrl = buildAppIconDataUrl(iconOpt.id, accentOpt.id);
        expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
      }
    }

    // Distinct accent colors produce distinct SVG output
    expect(buildAppIconSvg('classic', 'sky')).not.toBe(
      buildAppIconSvg('classic', 'pink'),
    );
    expect(getAccentColorOption('purple').iconPalette.bgMid).toBe('#9468f6');
  });
});
