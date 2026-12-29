import { describe, expect, it } from "vitest";
import { getAgendaDateKey, getAgendaKeyboardTarget, getAgendaMonthGrid } from "./agenda";

describe("organization agenda dates", () => {
  it("builds a Monday-first six-week grid for February 2027", () => {
    const days = getAgendaMonthGrid("2027-02");
    expect(days).toHaveLength(42);
    expect(days[0]).toBe("2027-02-01");
    expect(days[days.length - 1]).toBe("2027-03-14");
  });

  it("builds a grid that includes the previous and next month", () => {
    const days = getAgendaMonthGrid("2026-12");
    expect(days[0]).toBe("2026-11-30");
    expect(days[35]).toBe("2027-01-04");
  });

  it("rejects malformed month keys", () => {
    expect(() => getAgendaMonthGrid("2026-13")).toThrow("Invalid month key");
    expect(() => getAgendaMonthGrid("December")).toThrow("Invalid month key");
  });

  it("converts timestamps into the organization's local calendar day", () => {
    expect(getAgendaDateKey("2026-12-29T23:30:00.000Z", "Africa/Ouagadougou")).toBe("2026-12-29");
    expect(getAgendaDateKey("2026-12-29T23:30:00.000Z", "Asia/Tokyo")).toBe("2026-12-30");
  });

  it("moves the focused day with arrow keys across month and year boundaries", () => {
    expect(getAgendaKeyboardTarget("2026-12-31", "ArrowRight")).toBe("2027-01-01");
    expect(getAgendaKeyboardTarget("2027-01-01", "ArrowLeft")).toBe("2026-12-31");
    expect(getAgendaKeyboardTarget("2027-01-04", "ArrowUp")).toBe("2026-12-28");
    expect(getAgendaKeyboardTarget("2027-01-04", "ArrowDown")).toBe("2027-01-11");
  });

  it("moves to Monday and Sunday of the focused week", () => {
    expect(getAgendaKeyboardTarget("2026-12-30", "Home")).toBe("2026-12-28");
    expect(getAgendaKeyboardTarget("2026-12-30", "End")).toBe("2027-01-03");
  });

  it("ignores keys that are not calendar navigation keys", () => {
    expect(getAgendaKeyboardTarget("2026-12-29", "Enter")).toBeNull();
    expect(getAgendaKeyboardTarget("2026-12-29", "Escape")).toBeNull();
  });

  it("rejects impossible civil dates for keyboard navigation", () => {
    expect(() => getAgendaKeyboardTarget("2026-02-30", "ArrowRight")).toThrow("Invalid date key");
    expect(() => getAgendaKeyboardTarget("not-a-date", "ArrowRight")).toThrow("Invalid date key");
  });
});
