import { describe, expect, it } from "vitest";
import { buildWorkspaceSignals } from "./workspace-signals";
import type { WorkspacePulse } from "./workspace-pulse";

const pulse: WorkspacePulse = {
  accountCount: 1,
  cash: 125000n,
  receivables: 145000n,
  overdue: 65000n,
  pipeline: 100000n,
  opportunityCount: 1,
  score: 72,
  band: "À surveiller",
};

describe("buildWorkspaceSignals", () => {
  it("prioritizes overdue receivables and points to the matching workflow", () => {
    const signals = buildWorkspaceSignals(pulse, "org-123");
    expect(signals[0]).toMatchObject({
      id: "overdue-receivables",
      tone: "attention",
      priority: 1,
      href: "/app/org-123/receivables",
    });
  });

  it("does not invent a health score when no reference-currency account exists", () => {
    const signals = buildWorkspaceSignals({ ...pulse, score: null, band: "À configurer", accountCount: 0 }, "org-123");
    expect(signals.some((signal) => signal.id === "cash-setup")).toBe(true);
  });

  it("flags negative cash without changing the underlying amount", () => {
    const signals = buildWorkspaceSignals({ ...pulse, cash: -2500n }, "org-123");
    expect(signals[0].id).toBe("negative-cash");
  });

  it("uses a neutral positive state only when no other signal exists", () => {
    const signals = buildWorkspaceSignals({
      ...pulse,
      cash: 5000n,
      receivables: 0n,
      overdue: 0n,
      opportunityCount: 2,
    }, "org-123");
    expect(signals).toEqual([expect.objectContaining({
      id: "steady-operations",
      tone: "positive",
      href: "/app/org-123/analytics",
    })]);
  });

  it("limits the list to three prioritized, organization-scoped actions", () => {
    const signals = buildWorkspaceSignals({
      ...pulse,
      cash: -1n,
      score: null,
      overdue: 1n,
      opportunityCount: 0,
    }, "org-123");
    expect(signals).toHaveLength(3);
    expect(signals.every((signal) => signal.href.startsWith("/app/org-123/"))).toBe(true);
    expect(signals.map((signal) => signal.priority)).toEqual([1, 1, 2]);
  });
});
