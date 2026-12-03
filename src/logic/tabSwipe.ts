export const TAB_ORDER = ['today', 'calendar', 'settings'] as const;

export type TabKey = (typeof TAB_ORDER)[number];

export type TabSwipeAxis = 'undecided' | 'horizontal' | 'vertical';

export const TAB_SWIPE_BLOCKED_SELECTOR =
  '[data-no-tab-swipe="true"], [role="dialog"], input, textarea, select, [contenteditable="true"]';

/**
 * Wraps around TAB_ORDER in both directions:
 * - delta = +1: today -> calendar -> settings -> today
 * - delta = -1: today -> settings -> calendar -> today
 */
export function stepTab(current: TabKey, delta: -1 | 1): TabKey {
  const index = TAB_ORDER.indexOf(current);
  const len = TAB_ORDER.length;
  const nextIndex = (((index === -1 ? 0 : index) + delta) % len + len) % len;
  return TAB_ORDER[nextIndex];
}

/**
 * Locks swipe axis only when horizontal intent is clearly stronger than vertical scroll.
 */
export function detectTabSwipeAxis(
  dx: number,
  dy: number,
  thresholdPx = 12,
): TabSwipeAxis {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < thresholdPx) {
    return 'undecided';
  }
  return absX >= absY * 1.3 ? 'horizontal' : 'vertical';
}

/**
 * Applies gentle elastic resistance for visual feedback while pulling horizontally.
 */
export function computeTabDragVisualOffset(dx: number, maxVisualPx = 72): number {
  const resisted = dx * 0.42;
  return Math.max(-maxVisualPx, Math.min(maxVisualPx, resisted));
}

/**
 * Decides tab transition delta on finger release:
 * - Finger right-to-left (dx < 0) => +1 (next tab: today -> calendar -> settings -> today)
 * - Finger left-to-right (dx > 0) => -1 (prev tab: today -> settings -> calendar -> today)
 */
export function decideTabSwipeDelta(
  dx: number,
  durationMs: number,
  viewportWidthPx: number,
): -1 | 0 | 1 {
  const absX = Math.abs(dx);
  if (absX < 28) {
    return 0;
  }

  const distanceThreshold = Math.max(56, Math.min(100, viewportWidthPx * 0.18));
  const velocity = durationMs > 0 ? absX / durationMs : 0;
  const isFastFlick = durationMs > 0 && durationMs <= 300 && absX >= 32 && velocity >= 0.35;

  if (absX >= distanceThreshold || isFastFlick) {
    return dx < 0 ? 1 : -1;
  }
  return 0;
}
