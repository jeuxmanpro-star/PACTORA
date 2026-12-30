import { describe, expect, it } from "vitest";
import { buildContinuitySummary, sortContinuityEvents, type ContinuityEvent } from "./continuity";

const event = (id: string, date: string, status = "open"): ContinuityEvent => ({
  id, kind: "task", title: id, description: "", date, status, href: "/tasks",
});

describe("PACTORA Continuity", () => {
  it("summarizes open, overdue and upcoming commitments without counting terminal states", () => {
    const summary = buildContinuitySummary([
      event("late", "2026-12-01"), event("next", "2026-12-30"), event("done", "2026-12-02", "completed"),
    ], "2026-12-29");
    expect(summary).toMatchObject({ total: 3, open: 2, overdue: 1, upcoming: 1, next: { id: "next" } });
  });
  it("sorts deterministically by date then title", () => {
    expect(sortContinuityEvents([event("b", "2026-12-30"), event("c", "2026-12-29"), event("a", "2026-12-30")]).map((item) => item.id)).toEqual(["c", "a", "b"]);
  });
});
