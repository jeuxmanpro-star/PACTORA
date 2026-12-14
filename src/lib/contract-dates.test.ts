import { describe, expect, it } from "vitest";
import { getObligationDueState, obligationDueLabel } from "./contract-dates";

describe("contract obligation due dates", () => {
  it("classifies overdue, today, next-seven-day and later dates using calendar days", () => {
    expect(getObligationDueState("2026-12-13", "2026-12-14")).toEqual({ kind: "overdue", daysUntilDue: -1 });
    expect(getObligationDueState("2026-12-14", "2026-12-14")).toEqual({ kind: "due_today", daysUntilDue: 0 });
    expect(getObligationDueState("2026-12-21", "2026-12-14")).toEqual({ kind: "upcoming", daysUntilDue: 7 });
    expect(getObligationDueState("2026-12-22", "2026-12-14")).toEqual({ kind: "future", daysUntilDue: 8 });
  });

  it("does not use elapsed hours or the browser timezone for date-only values", () => {
    expect(getObligationDueState("2027-01-01", "2026-12-31")).toEqual({ kind: "upcoming", daysUntilDue: 1 });
  });

  it("handles missing and malformed dates without throwing", () => {
    expect(getObligationDueState(null, "2026-12-14")).toEqual({ kind: "undated", daysUntilDue: null });
    expect(getObligationDueState("2026-02-30", "2026-12-14")).toEqual({ kind: "undated", daysUntilDue: null });
    expect(getObligationDueState("2026-12-14", "not-a-date")).toEqual({ kind: "undated", daysUntilDue: null });
  });

  it("produces clear French labels", () => {
    expect(obligationDueLabel({ kind: "overdue", daysUntilDue: -3 })).toBe("En retard de 3 jours");
    expect(obligationDueLabel({ kind: "due_today", daysUntilDue: 0 })).toBe("Échéance aujourd’hui");
    expect(obligationDueLabel({ kind: "upcoming", daysUntilDue: 2 })).toBe("Dans 2 jours");
    expect(obligationDueLabel({ kind: "undated", daysUntilDue: null })).toBe("Sans échéance");
  });
});
