import { describe, expect, it } from "vitest";
import { calendarDateKey, getCalendarMonthDays, taskDueDateKey } from "./task-calendar";

describe("task calendar dates", () => {
  it("creates a stable local date key", () => {
    expect(calendarDateKey(new Date(2026, 11, 29))).toBe("2026-12-29");
  });

  it("keeps date-only database values on their original calendar day", () => {
    expect(taskDueDateKey("2026-12-29")).toBe("2026-12-29");
  });

  it("rejects impossible date-only values instead of displaying a shifted date", () => {
    expect(taskDueDateKey("2026-02-30")).toBeNull();
    expect(taskDueDateKey("2026-13-01")).toBeNull();
  });

  it("converts timestamp values to the browser's local calendar day", () => {
    expect(taskDueDateKey("not-a-date")).toBeNull();
    expect(taskDueDateKey(null)).toBeNull();
    expect(taskDueDateKey("2026-12-29T12:00:00.000Z")).toBe(calendarDateKey(new Date("2026-12-29T12:00:00.000Z")));
  });

  it("returns a six-week Monday-first grid containing the whole month", () => {
    const days = getCalendarMonthDays(new Date(2026, 11, 15));
    expect(days).toHaveLength(42);
    expect(days[0].getDay()).toBe(1);
    expect(days.some(day => day.getFullYear() === 2026 && day.getMonth() === 11 && day.getDate() === 1)).toBe(true);
    expect(days.some(day => day.getFullYear() === 2026 && day.getMonth() === 11 && day.getDate() === 31)).toBe(true);
  });
});
