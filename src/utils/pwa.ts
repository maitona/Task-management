const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

export function formatJapaneseDate(date: Date): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const weekday = WEEKDAYS_JA[date.getDay()];
  return `${month}月${day}日（${weekday}）`;
}

export function isStandaloneDisplayMode(
  matchMediaFn?: (query: string) => { matches: boolean },
  iosStandalone?: boolean,
): boolean {
  if (iosStandalone === true) {
    return true;
  }
  if (typeof matchMediaFn === 'function') {
    return matchMediaFn('(display-mode: standalone)').matches;
  }
  return false;
}
