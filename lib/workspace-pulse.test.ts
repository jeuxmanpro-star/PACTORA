import { describe, expect, it } from "vitest";
import { calculateWorkspacePulse } from "./workspace-pulse";

const base = {
  currency: "XOF",
  today: "2026-12-29",
  accounts: [{ id: "cash-xof", currency: "XOF" }, { id: "cash-eur", currency: "EUR" }],
  balances: [
    { account_id: "cash-xof", balance_minor: "125000" },
    { account_id: "cash-eur", balance_minor: "900000" },
    { account_id: "unknown", balance_minor: "7000" },
  ],
  invoices: [
    { id: "inv-1", total_minor: "100000", currency: "XOF", due_date: "2026-12-20" },
    { id: "inv-2", total_minor: "80000", currency: "XOF", due_date: "2027-01-10" },
    { id: "inv-eur", total_minor: "500000", currency: "EUR", due_date: "2026-12-01" },
  ],
  payments: [{ sales_document_id: "inv-1", amount_minor: "30000" }],
  credits: [{ credited_invoice_id: "inv-1", total_minor: "10000" }],
  refunds: [{ sales_document_id: "inv-1", amount_minor: "5000" }],
  opportunities: [
    { currency_code: "XOF", amount_minor: "200000", probability: 50 },
    { currency_code: "EUR", amount_minor: "900000", probability: 80 },
  ],
};

describe("calculateWorkspacePulse", () => {
  it("uses only the organisation currency and nets payments, credits and refunds", () => {
    const result = calculateWorkspacePulse(base);
    expect(result.accountCount).toBe(1);
    expect(result.cash).toBe(125000n);
    expect(result.receivables).toBe(145000n);
    expect(result.overdue).toBe(65000n);
    expect(result.pipeline).toBe(100000n);
    expect(result.opportunityCount).toBe(1);
    expect(result.scoreBreakdown).toEqual({ cash: { score: 40, max: 40 }, receivables: { score: 20, max: 35 }, pipeline: { score: 25, max: 25 } });
  });

  it("does not invent a score before a matching cash account exists", () => {
    const result = calculateWorkspacePulse({
      ...base,
      accounts: [{ id: "cash-eur", currency: "EUR" }],
    });
    expect(result.score).toBeNull();
    expect(result.band).toBe("À configurer");
  });

  it("keeps arithmetic exact for large minor-unit amounts", () => {
    const result = calculateWorkspacePulse({
      ...base,
      invoices: [{ id: "large", total_minor: "9007199254740993000", currency: "XOF", due_date: null }],
      payments: [],
      credits: [],
      refunds: [],
      opportunities: [{ currency_code: "XOF", amount_minor: "9007199254740993000", probability: 33 }],
    });
    expect(result.receivables).toBe(9007199254740993000n);
    expect(result.pipeline).toBe(2972375754064527690n);
  });

  it("does not reward a pipeline that exists only in another currency", () => {
    const withForeignPipeline = calculateWorkspacePulse({
      ...base,
      opportunities: [{ currency_code: "EUR", amount_minor: "900000", probability: 80 }],
    });
    const withoutPipeline = calculateWorkspacePulse({ ...base, opportunities: [] });
    expect(withForeignPipeline.pipeline).toBe(0n);
    expect(withForeignPipeline.score).toBe(withoutPipeline.score);
  });

  it("ignores invoices that are fully settled or over-credited", () => {
    const result = calculateWorkspacePulse({
      ...base,
      invoices: [{ id: "settled", total_minor: "1000", currency: "XOF", due_date: "2026-01-01" }],
      payments: [{ sales_document_id: "settled", amount_minor: "1200" }],
      credits: [],
      refunds: [],
      opportunities: [],
    });
    expect(result.receivables).toBe(0n);
    expect(result.overdue).toBe(0n);
  });

  it("does not count opportunities held in another currency", () => {
    const result = calculateWorkspacePulse({
      ...base,
      opportunities: [{ currency_code: "EUR", amount_minor: "900000", probability: 80 }],
    });
    expect(result.pipeline).toBe(0n);
    expect(result.opportunityCount).toBe(0);
  });

  it("reopens only the refunded cash portion after a credit note", () => {
    const result = calculateWorkspacePulse({
      ...base,
      invoices: [{ id: "part-paid", total_minor: "1000", currency: "XOF", due_date: "2026-12-28" }],
      payments: [{ sales_document_id: "part-paid", amount_minor: "800" }],
      credits: [{ credited_invoice_id: "part-paid", total_minor: "300" }],
      refunds: [{ sales_document_id: "part-paid", amount_minor: "200" }],
      opportunities: [],
    });
    expect(result.receivables).toBe(100n);
    expect(result.overdue).toBe(100n);
  });

  it("does not let unrelated ledger rows alter an invoice balance", () => {
    const result = calculateWorkspacePulse({
      ...base,
      invoices: [{ id: "target", total_minor: "1000", currency: "XOF", due_date: "2026-12-30" }],
      payments: [{ sales_document_id: "other", amount_minor: "900" }],
      credits: [{ credited_invoice_id: "other", total_minor: "800" }, { credited_invoice_id: null, total_minor: "100" }],
      refunds: [{ sales_document_id: "other", amount_minor: "700" }],
      opportunities: [],
    });
    expect(result.receivables).toBe(1000n);
    expect(result.overdue).toBe(0n);
  });

  it("treats an unknown due date as not overdue rather than guessing a past date", () => {
    const result = calculateWorkspacePulse({
      ...base,
      invoices: [{ id: "undated", total_minor: "500", currency: "XOF", due_date: null }],
      payments: [],
      credits: [],
      refunds: [],
      opportunities: [],
    });
    expect(result.receivables).toBe(500n);
    expect(result.overdue).toBe(0n);
  });

  it("keeps a negative cash position visible instead of converting it to zero", () => {
    const result = calculateWorkspacePulse({
      ...base,
      balances: [{ account_id: "cash-xof", balance_minor: "-2500" }],
      invoices: [],
      payments: [],
      credits: [],
      refunds: [],
      opportunities: [],
    });
    expect(result.cash).toBe(-2500n);
    expect(result.score).toBe(45);
    expect(result.band).toBe("Vigilance");
    expect(result.scoreBreakdown.cash).toEqual({ score: 0, max: 40 });
  });
});
