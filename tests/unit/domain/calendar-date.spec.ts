import { describe, expect, it } from "vitest";
import {
  compareCalendarDates,
  daysInMonth,
  formatCalendarDate,
  formatDayOfMonth,
  nextDay,
  parseCalendarDate,
} from "@/shared/utils/calendar-date";

describe("暦日", () => {
  it.each([
    { date: { year: 2026, month: 11, day: 23 }, text: "11月23日（月）" },
    { date: { year: 2027, month: 1, day: 1 }, text: "1月1日（金）" },
    { date: { year: 2028, month: 2, day: 29 }, text: "2月29日（火）" },
  ])("$text と表記する", ({ date, text }) => {
    expect(formatCalendarDate(date)).toBe(text);
  });

  it.each([
    { from: [2026, 11, 30], to: [2026, 12, 1] },
    { from: [2026, 12, 31], to: [2027, 1, 1] },
    { from: [2027, 2, 28], to: [2027, 3, 1] },
    { from: [2028, 2, 28], to: [2028, 2, 29] },
  ])("$from の翌日は $to", ({ from, to }) => {
    const [year = 0, month = 0, day = 0] = from;
    const next = nextDay({ year, month, day });
    expect([next.year, next.month, next.day]).toEqual(to);
  });

  it("存在する日付だけを受け付ける", () => {
    expect(parseCalendarDate(2028, 2, 29)).toEqual({
      ok: true,
      value: { year: 2028, month: 2, day: 29 },
    });
    for (const [year, month, day] of [
      [2027, 2, 29],
      [2026, 13, 1],
      [2026, 11, 0],
      [2026, 11, 1.5],
      [2026, NaN, 1],
    ] as const) {
      expect(parseCalendarDate(year, month, day)).toEqual({
        ok: false,
        error: { code: "date-invalid" },
      });
    }
  });
});

describe("カレンダーに使う計算", () => {
  it.each([
    [2026, 11, 30],
    [2026, 12, 31],
    [2027, 2, 28],
    [2028, 2, 29],
  ])("%i年%i月は%i日まで", (year, month, days) => {
    expect(daysInMonth(year, month)).toBe(days);
  });

  it("月を省いた形で表記する", () => {
    expect(formatDayOfMonth({ year: 2026, month: 11, day: 24 })).toBe(
      "24日（火）",
    );
  });

  it("年・月をまたいで前後を比べる", () => {
    const a = { year: 2026, month: 12, day: 31 };
    const b = { year: 2027, month: 1, day: 1 };
    expect(compareCalendarDates(a, b)).toBeLessThan(0);
    expect(compareCalendarDates(b, a)).toBeGreaterThan(0);
    expect(compareCalendarDates(a, { ...a })).toBe(0);
  });
});
