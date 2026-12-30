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
  scoreBreakdown: {
    cash: { score: 40, max: 40 },
    receivables: { score: 7, max: 35 },
    pipeline: { score: 25, max: 25 },
  },
  band: "À surveiller",
};

const contractContext = {
  today: "2026-12-29",
  obligations: [
    { id: "later", contract_id: "contract-a", title: "Livraison finale", status: "open", due_date: "2027-01-20", obligation_type: "deliverable" },
    { id: "late", contract_id: "contract-a", title: "Rapport mensuel", status: "in_progress", due_date: "2026-12-20", obligation_type: "compliance" },
  ],
  contracts: [{ id: "contract-a", contract_number: "CTR-2026-001", status: "active" }],
} as const;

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

  it("surfaces the nearest overdue obligation from an active contract", () => {
    const signals = buildWorkspaceSignals(
      { ...pulse, overdue: 0n },
      "org-123",
      contractContext,
    );
    expect(signals[0]).toMatchObject({
      id: "contract-obligation-late",
      tone: "attention",
      priority: 1,
      href: "/app/org-123/contracts/contract-a",
    });
  });

  it("surfaces multiple due obligations in urgency order instead of hiding all but the first", () => {
    const signals = buildWorkspaceSignals(
      { ...pulse, overdue: 0n, receivables: 0n, opportunityCount: 2 },
      "org-123",
      {
        ...contractContext,
        obligations: [
          { id: "due-soon", contract_id: "contract-a", title: "Paiement fournisseur", status: "open", due_date: "2027-01-03", obligation_type: "payment" },
          { id: "late", contract_id: "contract-a", title: "Rapport mensuel", status: "in_progress", due_date: "2026-12-20", obligation_type: "compliance" },
          { id: "later", contract_id: "contract-a", title: "Livraison finale", status: "open", due_date: "2027-01-20", obligation_type: "deliverable" },
        ],
      },
    );
    expect(signals.map((signal) => signal.id)).toEqual([
      "contract-obligation-late",
      "contract-obligation-due-soon",
      "contract-obligation-later",
    ]);
    expect(signals.map((signal) => signal.priority)).toEqual([1, 2, 3]);
  });

  it("ignores obligations belonging to inactive or missing contracts", () => {
    const signals = buildWorkspaceSignals(
      { ...pulse, overdue: 0n },
      "org-123",
      {
        today: "2026-12-29",
        obligations: [
          { id: "inactive", contract_id: "contract-closed", title: "Ancien engagement", status: "open", due_date: "2026-12-28", obligation_type: "other" },
          { id: "missing", contract_id: "unknown", title: "Contrat absent", status: "open", due_date: "2026-12-28", obligation_type: "other" },
        ],
        contracts: [{ id: "contract-closed", contract_number: "CTR-OLD", status: "closed" }],
      },
    );
    expect(signals.some((signal) => signal.id.startsWith("contract-obligation-"))).toBe(false);
  });

  it("ignores completed, malformed and impossible calendar dates", () => {
    const signals = buildWorkspaceSignals(
      { ...pulse, overdue: 0n },
      "org-123",
      {
        ...contractContext,
        obligations: [
          { id: "done", contract_id: "contract-a", title: "Terminé", status: "completed", due_date: "2026-12-20", obligation_type: "other" },
          { id: "format", contract_id: "contract-a", title: "Format incorrect", status: "open", due_date: "20-12-2026", obligation_type: "other" },
          { id: "impossible", contract_id: "contract-a", title: "Date impossible", status: "open", due_date: "2026-02-30", obligation_type: "other" },
        ],
      },
    );
    expect(signals.some((signal) => signal.id.startsWith("contract-obligation-"))).toBe(false);
  });

  it("does not calculate contract urgency when the workspace date is invalid", () => {
    const signals = buildWorkspaceSignals(
      { ...pulse, overdue: 0n },
      "org-123",
      { ...contractContext, today: "2026-02-30" },
    );
    expect(signals.some((signal) => signal.id.startsWith("contract-obligation-"))).toBe(false);
  });
});
