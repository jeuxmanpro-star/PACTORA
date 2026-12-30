import { describe, expect, it } from "vitest";
import { getAgendaDateKey, getAgendaKeyboardTarget, getAgendaMonthGrid, hasAgendaSourceOverflow } from "./agenda";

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

  it("moves to the previous and next month with PageUp and PageDown", () => {
    expect(getAgendaKeyboardTarget("2026-12-31", "PageUp")).toBe("2026-11-30");
    expect(getAgendaKeyboardTarget("2026-01-31", "PageDown")).toBe("2026-02-28");
  });

  it("moves one year with Shift+PageUp and Shift+PageDown", () => {
    expect(getAgendaKeyboardTarget("2026-12-31", "PageUp", true)).toBe("2025-12-31");
    expect(getAgendaKeyboardTarget("2026-02-28", "PageDown", true)).toBe("2027-02-28");
    expect(getAgendaKeyboardTarget("2028-02-29", "PageUp", true)).toBe("2027-02-28");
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


describe("contract obligation agenda events", () => {
  const contracts = [
    { id: "active-contract", contract_number: "CTR-2026-00001", status: "active" },
    { id: "draft-contract", contract_number: "CTR-2026-00002", status: "draft" },
  ];
  const obligations = [
    { id: "open", contract_id: "active-contract", title: "Livrer le rapport", status: "open", due_date: "2026-12-31", obligation_type: "deliverable" },
    { id: "progress", contract_id: "active-contract", title: "Renouveler", status: "in_progress", due_date: "2027-01-05", obligation_type: "renewal" },
    { id: "fulfilled", contract_id: "active-contract", title: "Déjà terminé", status: "fulfilled", due_date: "2026-12-30", obligation_type: "payment" },
    { id: "draft", contract_id: "draft-contract", title: "Brouillon", status: "open", due_date: "2026-12-30", obligation_type: "other" },
    { id: "undated", contract_id: "active-contract", title: "Sans date", status: "open", due_date: null, obligation_type: "other" },
  ];

  it("includes only dated open obligations from active contracts with a dossier link", async () => {
    const { getContractObligationAgendaEvents } = await import("./agenda");
    expect(getContractObligationAgendaEvents("org-1", obligations, contracts)).toEqual([
      {
        id: "obligation-open",
        title: "Livrer le rapport",
        date: "2026-12-31",
        kind: "obligation",
        status: "open",
        priority: "normal",
        href: "/app/org-1/contracts/active-contract",
        detail: "Contrat CTR-2026-00001 · Livrable",
      },
      {
        id: "obligation-progress",
        title: "Renouveler",
        date: "2027-01-05",
        kind: "obligation",
        status: "in_progress",
        priority: "normal",
        href: "/app/org-1/contracts/active-contract",
        detail: "Contrat CTR-2026-00001 · Renouvellement",
      },
    ]);
  });

  it("rejects malformed due dates", async () => {
    const { getContractObligationAgendaEvents } = await import("./agenda");
    expect(getContractObligationAgendaEvents("org-1", [
      { id: "bad", contract_id: "active-contract", title: "Invalid", status: "open", due_date: "2026-02-30", obligation_type: "other" },
    ], contracts)).toEqual([]);
  });
});


describe("agenda source completeness", () => {
  it("does not flag a complete result at the documented query limits", () => {
    expect(hasAgendaSourceOverflow({ tasks: 250, invoices: 250, obligations: 500, contracts: 500 })).toBe(false);
  });

  it("flags a source when the extra sentinel row proves the bounded result was truncated", () => {
    expect(hasAgendaSourceOverflow({ tasks: 251, invoices: 0, obligations: 0, contracts: 0 })).toBe(true);
    expect(hasAgendaSourceOverflow({ tasks: 0, invoices: 251, obligations: 0, contracts: 0 })).toBe(true);
    expect(hasAgendaSourceOverflow({ tasks: 0, invoices: 0, obligations: 501, contracts: 0 })).toBe(true);
    expect(hasAgendaSourceOverflow({ tasks: 0, invoices: 0, obligations: 0, contracts: 501 })).toBe(true);
  });
});
