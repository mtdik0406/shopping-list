import { err, ok, type Result } from "./result";

/** 時刻とタイムゾーンを持たない暦日。 */
export interface CalendarDate {
  readonly year: number;
  /** 1〜12 */
  readonly month: number;
  readonly day: number;
}

const WEEKDAYS = "日月火水木金土";

// 端末のタイムゾーンで日付がずれないように、UTC だけで計算する。
function toUtc({ year, month, day }: CalendarDate): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function fromUtc(date: Date): CalendarDate {
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function parseCalendarDate(
  year: number,
  month: number,
  day: number,
): Result<CalendarDate, { readonly code: "date-invalid" }> {
  const actual = fromUtc(toUtc({ year, month, day }));
  return actual.year === year && actual.month === month && actual.day === day
    ? ok(actual)
    : err({ code: "date-invalid" });
}

export function compareCalendarDates(a: CalendarDate, b: CalendarDate): number {
  return toUtc(a).getTime() - toUtc(b).getTime();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 0＝日曜。 */
export function weekdayOf(date: CalendarDate): number {
  return toUtc(date).getUTCDay();
}

/** 月を省いた「23日（月）」の形。 */
export function formatDayOfMonth(date: CalendarDate): string {
  return `${String(date.day)}日（${WEEKDAYS.charAt(weekdayOf(date))}）`;
}

export function nextDay({ year, month, day }: CalendarDate): CalendarDate {
  return fromUtc(toUtc({ year, month, day: day + 1 }));
}

/** 「11月23日（月）」の形（ui.md 第4章）。 */
export function formatCalendarDate(date: CalendarDate): string {
  const weekday = WEEKDAYS.charAt(toUtc(date).getUTCDay());
  return `${String(date.month)}月${String(date.day)}日（${weekday}）`;
}

/** 端末のタイムゾーンでの、その時刻の暦日。 */
export function calendarDateOf(time: Date): CalendarDate {
  return {
    year: time.getFullYear(),
    month: time.getMonth() + 1,
    day: time.getDate(),
  };
}
