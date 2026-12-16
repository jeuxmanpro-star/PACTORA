import { describe, expect, it } from "vitest";
import { automationRuleStatus, buildAutomationAction, buildAutomationCondition } from "./automation-studio";

describe("automation studio configuration", () => {
  it("builds an unconditional AND tree when no condition is selected", () => {
    expect(buildAutomationCondition({ mode: "none", field: "payload.currency", operator: "eq", value: "" }))
      .toEqual({ op: "and", children: [] });
  });

  it("builds a typed allow-listed leaf condition", () => {
    expect(buildAutomationCondition({ mode: "match", field: "payload.currency", operator: "eq", value: "XOF" }))
      .toEqual({ op: "and", children: [{ field: "payload.currency", operator: "eq", value: "XOF" }] });
  });

  it("rejects empty or oversized condition values", () => {
    expect(() => buildAutomationCondition({ mode: "match", field: "payload.currency", operator: "eq", value: " " })).toThrow();
    expect(() => buildAutomationCondition({ mode: "match", field: "payload.currency", operator: "eq", value: "x".repeat(161) })).toThrow();
  });

  it("builds task and notification actions with only their supported fields", () => {
    expect(buildAutomationAction({ type: "create_task", title: "Relancer le client", details: "Avant vendredi", assigneeId: "member-id", priority: "high" }))
      .toEqual({ type: "create_task", title: "Relancer le client", description: "Avant vendredi", assignee_id: "member-id", priority: "high" });
    expect(buildAutomationAction({ type: "in_app_notice", title: "Facture émise", details: "Une nouvelle facture est disponible.", assigneeId: "member-id" }))
      .toEqual({ type: "in_app_notice", title: "Facture émise", body: "Une nouvelle facture est disponible.", user_id: "member-id" });
  });

  it("rejects malformed actions and presents draft/paused/active states distinctly", () => {
    expect(() => buildAutomationAction({ type: "in_app_notice", title: "Info", details: "" })).toThrow();
    expect(automationRuleStatus(false, null).label).toBe("Brouillon");
    expect(automationRuleStatus(false, "2026-12-16T00:00:00Z").label).toBe("En pause");
    expect(automationRuleStatus(true, "2026-12-16T00:00:00Z").label).toBe("Active");
  });
});
