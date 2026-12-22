/**
 * Dynamic daily notification calculator for Cloudflare Worker.
 * Mirrors src/logic/{dateUtils,frequency,scheduler,today,notifications}.ts with zero dependencies,
 * so scheduled tasks and overdue carry-over tasks are computed live for any JST date forever
 * without requiring the user to reopen the app.
 */

const MS_PER_DAY = 86_400_000;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_REMIND_COUNT = 5;

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseDate(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid DateString: "${dateStr}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error(`Invalid calendar date: "${dateStr}"`);
  }
  return { year, month, day };
}

function formatDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function toUtcMs(dateStr) {
  const { year, month, day } = parseDate(dateStr);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms) {
  const d = new Date(ms);
  return formatDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function addDays(dateStr, days) {
  return fromUtcMs(toUtcMs(dateStr) + days * MS_PER_DAY);
}

function diffDays(from, to) {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

function addMonthsClamped(anchorDate, months) {
  const { year, month, day } = parseDate(anchorDate);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (((totalMonths % 12) + 12) % 12) + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return formatDate(targetYear, targetMonth, targetDay);
}

function compareDate(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function minDate(a, b) {
  return a <= b ? a : b;
}

function maxDate(a, b) {
  return a >= b ? a : b;
}

function uniqueSortedDates(dates) {
  return Array.from(new Set(dates)).sort(compareDate);
}

function isSingleTask(task) {
  return task?.kind === 'single';
}

function clampPeriodLength(periodLength) {
  if (!Number.isFinite(periodLength)) return 1;
  return Math.max(1, Math.trunc(periodLength));
}

function getMaxCountForPeriod(periodLength, periodUnit) {
  const n = clampPeriodLength(periodLength);
  switch (periodUnit) {
    case 'day':
      return n;
    case 'week':
      return n * 7;
    case 'month':
      return n * 28;
    default:
      return n;
  }
}

function clampCount(count, periodLength, periodUnit) {
  const max = getMaxCountForPeriod(periodLength, periodUnit);
  if (!Number.isFinite(count)) return 1;
  return Math.min(max, Math.max(1, Math.trunc(count)));
}

function generateSegmentDates(segment, defaults, rangeStart, rangeEnd, endDate) {
  if (rangeStart > rangeEnd) return [];

  const effectiveStart = maxDate(rangeStart, segment.activeFrom);
  let effectiveEnd = rangeEnd;
  if (segment.activeUntil != null) {
    effectiveEnd = minDate(effectiveEnd, segment.activeUntil);
  }
  if (endDate != null) {
    effectiveEnd = minDate(effectiveEnd, addDays(endDate, -1));
  }
  if (effectiveStart > effectiveEnd) return [];

  const unit = segment.periodUnit ?? defaults.periodUnit;
  const periodLength = clampPeriodLength(segment.periodLength ?? defaults.periodLength);
  const count = clampCount(segment.count ?? defaults.count, periodLength, unit);
  const results = [];

  if (unit === 'day' || unit === 'week') {
    const periodDays = unit === 'day' ? periodLength : periodLength * 7;
    let k = 0;
    if (segment.anchorDate < effectiveStart) {
      const elapsedDays = diffDays(segment.anchorDate, effectiveStart);
      k = Math.max(0, Math.floor(elapsedDays / periodDays) - 1);
    }

    for (; ; k++) {
      const periodStart = addDays(segment.anchorDate, k * periodDays);
      if (periodStart > effectiveEnd) break;
      for (let i = 0; i < count; i++) {
        const offset = Math.round((i * periodDays) / count);
        const date = addDays(periodStart, offset);
        if (date > effectiveEnd) break;
        if (date >= effectiveStart) {
          results.push(date);
        }
      }
    }
    return results;
  }

  // periodUnit === 'month'
  let k = 0;
  if (segment.anchorDate < effectiveStart) {
    const anchor = parseDate(segment.anchorDate);
    const start = parseDate(effectiveStart);
    const monthsElapsed = (start.year - anchor.year) * 12 + (start.month - anchor.month);
    k = Math.max(0, Math.floor(monthsElapsed / periodLength) - 1);
  }

  for (; ; k++) {
    const periodStart = addMonthsClamped(segment.anchorDate, k * periodLength);
    if (periodStart > effectiveEnd) break;
    const nextPeriodStart = addMonthsClamped(segment.anchorDate, (k + 1) * periodLength);
    const periodDays = diffDays(periodStart, nextPeriodStart);

    for (let i = 0; i < count; i++) {
      const offset = Math.round((i * periodDays) / count);
      const date = addDays(periodStart, offset);
      if (date > effectiveEnd) break;
      if (date >= effectiveStart) {
        results.push(date);
      }
    }
  }

  return results;
}

function getBaseScheduledDates(task, rangeStart, rangeEnd) {
  if (rangeStart > rangeEnd || !Array.isArray(task.schedules) || task.schedules.length === 0) {
    return [];
  }

  if (isSingleTask(task)) {
    const targetDate = task.schedules[0].anchorDate;
    if (task.endDate != null && targetDate >= task.endDate) {
      return [];
    }
    return targetDate >= rangeStart && targetDate <= rangeEnd ? [targetDate] : [];
  }

  const defaults = {
    count: task.count,
    periodLength: task.periodLength,
    periodUnit: task.periodUnit,
  };

  const allDates = [];
  for (const segment of task.schedules) {
    const segDates = generateSegmentDates(
      segment,
      defaults,
      rangeStart,
      rangeEnd,
      task.endDate ?? null,
    );
    for (const d of segDates) {
      allDates.push(d);
    }
  }
  return uniqueSortedDates(allDates);
}

function getScheduledDates(task, rangeStart, rangeEnd) {
  if (rangeStart > rangeEnd || !Array.isArray(task.schedules) || task.schedules.length === 0) {
    return [];
  }

  const moves = Array.isArray(task.moves) ? task.moves : [];
  const skipDates = Array.isArray(task.skipDates) ? task.skipDates : [];

  let expandedStart = rangeStart;
  let expandedEnd = rangeEnd;
  for (const move of moves) {
    if (move.to >= rangeStart && move.to <= rangeEnd) {
      expandedStart = minDate(expandedStart, move.from);
      expandedEnd = maxDate(expandedEnd, move.from);
    }
  }

  const baseDates = getBaseScheduledDates(task, expandedStart, expandedEnd);
  const skipSet = new Set(skipDates);
  const moveByFrom = new Map();
  for (const move of moves) {
    moveByFrom.set(move.from, move.to);
  }

  const dateSet = new Set();
  for (const baseDate of baseDates) {
    if (skipSet.has(baseDate)) continue;

    const movedTo = moveByFrom.get(baseDate);
    if (movedTo !== undefined) {
      if (task.endDate != null && movedTo >= task.endDate) continue;
      if (skipSet.has(movedTo)) continue;
      if (movedTo >= rangeStart && movedTo <= rangeEnd) {
        dateSet.add(movedTo);
      }
    } else if (baseDate >= rangeStart && baseDate <= rangeEnd) {
      dateSet.add(baseDate);
    }
  }

  return Array.from(dateSet).sort(compareDate);
}

function getTaskStartDate(task) {
  if (!Array.isArray(task.schedules) || task.schedules.length === 0) {
    return null;
  }
  let earliest = task.schedules[0].activeFrom;
  for (const seg of task.schedules) {
    if (seg.activeFrom < earliest) {
      earliest = seg.activeFrom;
    }
  }
  return earliest;
}

function hasCompletionInInterval(doneDates, startInclusive, endExclusive) {
  for (const d of doneDates) {
    if (d >= startInclusive && d < endExclusive) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluates whether a notification-enabled task is pending on `today`
 * (either scheduled today and uncompleted, or overdue carry-over and uncompleted).
 * Returns { kind: 'overdue' | 'scheduled', task } or null.
 */
function evaluatePendingToday(task, today) {
  const doneDates = Array.isArray(task.doneDates) ? task.doneDates : [];
  if (doneDates.includes(today)) {
    return null;
  }

  const taskStart = getTaskStartDate(task);
  const scheduledUpToToday =
    taskStart != null && taskStart <= today
      ? getScheduledDates(task, taskStart, today)
      : [];

  const isScheduledToday = scheduledUpToToday.includes(today);
  if (isScheduledToday) {
    if (isSingleTask(task) && doneDates.length > 0) {
      return null;
    }
    return { kind: 'scheduled', task };
  }

  const pastScheduled = scheduledUpToToday.filter((d) => d < today);
  const isEnded = task.endDate != null && today >= task.endDate;
  if (!isEnded && task.missedMode === 'carry' && pastScheduled.length > 0) {
    const lastPast = pastScheduled[pastScheduled.length - 1];
    const satisfiedBeforeToday = isSingleTask(task)
      ? doneDates.some((d) => d < today)
      : hasCompletionInInterval(doneDates, lastPast, today);

    if (!satisfiedBeforeToday) {
      return { kind: 'overdue', task };
    }
  }

  return null;
}

function isValidTime(value) {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

function dedupeNames(names) {
  return Array.from(new Set(names.filter((n) => typeof n === 'string' && n.trim().length > 0)));
}

function formatQuotedNames(names) {
  const unique = dedupeNames(names);
  if (unique.length === 0) return null;
  return unique.map((name) => `『${name}』`).join('');
}

function formatSummary(names) {
  const quoted = formatQuotedNames(names);
  return quoted ? `今日は${quoted}の日です` : null;
}

function formatCustom(names) {
  const quoted = formatQuotedNames(names);
  return quoted ? `${quoted}の時間です` : null;
}

function formatRemind(names) {
  const quoted = formatQuotedNames(names);
  return quoted ? `未完了のタスクがあります：${quoted}` : null;
}

function formatCustomWithRemind(customNames, allPendingNames) {
  const customUnique = dedupeNames(customNames);
  const customMsg = formatCustom(customUnique);
  if (!customMsg) return formatRemind(allPendingNames);

  const pendingUnique = dedupeNames(allPendingNames);
  const customSet = new Set(customUnique);
  const hasOtherPending = pendingUnique.some((name) => !customSet.has(name));
  if (!hasOtherPending) {
    return customMsg;
  }

  const pendingQuoted = formatQuotedNames(pendingUnique);
  return pendingQuoted ? `${customMsg}（未完了：${pendingQuoted}）` : customMsg;
}

/**
 * Computes the map of `HH:MM -> notification message` for a single JST date `today`
 * directly from task definitions, including uncompleted overdue carry-over tasks.
 */
export function computeDayNotificationSlots(
  tasks,
  defaultNotifyTime,
  today,
  remindTimes = [],
) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return {};
  }

  const pendingItems = [];
  for (const task of tasks) {
    if (!task || task.notifyEnabled === false) continue;
    try {
      const evaluated = evaluatePendingToday(task, today);
      if (evaluated) {
        pendingItems.push(evaluated);
      }
    } catch {
      // Skip malformed task safely so other tasks still notify
    }
  }

  if (pendingItems.length === 0) {
    return {};
  }

  // Keep exact ordering parity with frontend getTodayTasks(): overdue first, then scheduled
  pendingItems.sort((a, b) => {
    const order = { overdue: 0, scheduled: 1 };
    return order[a.kind] - order[b.kind];
  });

  const allPendingNames = dedupeNames(pendingItems.map((item) => item.task.name));
  if (allPendingNames.length === 0) {
    return {};
  }

  const customBySlot = new Map();
  for (const { task } of pendingItems) {
    if (isValidTime(task.notifyTime)) {
      const list = customBySlot.get(task.notifyTime);
      if (list) {
        list.push(task.name);
      } else {
        customBySlot.set(task.notifyTime, [task.name]);
      }
    }
  }

  const hasValidDefaultTime = isValidTime(defaultNotifyTime);
  const validRemindSlots = new Set(
    Array.isArray(remindTimes)
      ? remindTimes.filter(isValidTime).slice(0, MAX_REMIND_COUNT)
      : [],
  );

  const candidateTimes = new Set();
  if (hasValidDefaultTime) candidateTimes.add(defaultNotifyTime);
  for (const t of customBySlot.keys()) candidateTimes.add(t);
  for (const t of validRemindSlots) candidateTimes.add(t);

  const daySlots = {};
  for (const time of Array.from(candidateTimes).sort()) {
    const isSummarySlot = hasValidDefaultTime && time === defaultNotifyTime;
    const customNames = dedupeNames(customBySlot.get(time) ?? []);
    const isRemindSlot = validRemindSlots.has(time);

    let msg = null;
    if (isSummarySlot) {
      msg = formatSummary(allPendingNames);
    } else if (customNames.length > 0 && isRemindSlot) {
      msg = formatCustomWithRemind(customNames, allPendingNames);
    } else if (customNames.length > 0) {
      msg = formatCustom(customNames);
    } else if (isRemindSlot) {
      msg = formatRemind(allPendingNames);
    }

    if (msg !== null) {
      daySlots[time] = msg;
    }
  }

  return daySlots;
}
