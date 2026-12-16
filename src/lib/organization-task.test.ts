import { describe, expect, it } from "vitest";
import { getTaskStatusChoices, isOrganizationTaskOverdue } from "./organization-task";

describe("organization task lifecycle presentation", () => {
  it("offers only valid active-state transitions", () => {
    expect(getTaskStatusChoices("open",false).map(item=>item.value)).toEqual(["in_progress","blocked","completed","cancelled"]);
    expect(getTaskStatusChoices("in_progress",false).map(item=>item.value)).toContain("open");
    expect(getTaskStatusChoices("blocked",false).map(item=>item.value)).toContain("completed");
  });

  it("allows completed tasks to reopen only for managers", () => {
    expect(getTaskStatusChoices("completed",false)).toEqual([]);
    expect(getTaskStatusChoices("completed",true)).toEqual([{value:"open",label:"Rouvrir"}]);
  });

  it("keeps cancelled tasks terminal", () => {
    expect(getTaskStatusChoices("cancelled",true)).toEqual([]);
  });

  it("detects overdue tasks without flagging terminal or undated tasks", () => {
    const now = Date.parse("2026-12-16T12:00:00.000Z");
    expect(isOrganizationTaskOverdue("2026-12-16T11:59:00.000Z","open",now)).toBe(true);
    expect(isOrganizationTaskOverdue("2026-12-16T11:59:00.000Z","completed",now)).toBe(false);
    expect(isOrganizationTaskOverdue(null,"blocked",now)).toBe(false);
  });
});
