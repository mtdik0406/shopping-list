import {
  calendarDateOf,
  formatCalendarDate,
} from "@/shared/utils/calendar-date";

/** 「11月24日（火）14:30」の形（ui.md S-03・S-31）。端末のタイムゾーンで示す。 */
export function formatExpiry(time: Date): string {
  const hh = String(time.getHours()).padStart(2, "0");
  const mm = String(time.getMinutes()).padStart(2, "0");
  return `${formatCalendarDate(calendarDateOf(time))}${hh}:${mm}`;
}
