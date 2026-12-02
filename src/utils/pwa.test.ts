import { describe, expect, it } from 'vitest';
import { formatJapaneseDate, isStandaloneDisplayMode } from './pwa';

describe('pwa utils', () => {
  it('formats dates in Japanese with weekday', () => {
    const date = new Date(2026, 11, 2); // 2026-12-02 (Wed)
    expect(formatJapaneseDate(date)).toBe('12月2日（水）');
  });

  it('detects standalone mode via matchMedia', () => {
    expect(isStandaloneDisplayMode(() => ({ matches: true }), false)).toBe(true);
    expect(isStandaloneDisplayMode(() => ({ matches: false }), false)).toBe(false);
  });

  it('detects standalone mode via iOS navigator.standalone', () => {
    expect(isStandaloneDisplayMode(() => ({ matches: false }), true)).toBe(true);
  });
});
