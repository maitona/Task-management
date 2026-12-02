/** Parses "HH:MM" into minutes since 00:00 (0..1439). Falls back to 07:30 (450). */
export function timeStringToMinutes(time: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) {
    return 7 * 60 + 30;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Formats minutes since 00:00 (wrapped modulo 1440) into "HH:MM". */
export function minutesToTimeString(totalMinutes: number): string {
  const normalized = ((Math.trunc(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Adjusts "HH:MM" by `deltaMinutes` (e.g. +15, -15, +60, -60), wrapping across midnight. */
export function stepTimeString(time: string, deltaMinutes: number): string {
  return minutesToTimeString(timeStringToMinutes(time) + deltaMinutes);
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
