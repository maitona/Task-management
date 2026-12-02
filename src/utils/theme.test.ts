import { describe, expect, it } from 'vitest';
import {
  BACKUP_APP_ID,
  BACKUP_VERSION,
  parseAndValidateBackup,
  serializeBackup,
} from '../db/backup';
import { DEFAULT_SETTINGS } from '../db/defaults';
import { getAppVersionInfo, resolveEffectiveTheme } from './theme';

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
    }
  });
});
