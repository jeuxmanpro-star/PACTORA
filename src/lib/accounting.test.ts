import { describe, expect, it } from "vitest";
import {
  buildTrialBalanceRows,
  isEligibleAccountingMappingAccount,
  parseAccountingFilters,
  parseCustomAccountForm,
  parseManualJournalForm,
  parseReversalForm,
} from "./accounting";

const orgId = "11111111-1111-4111-8111-111111111111";
const accountA = "22222222-2222-4222-8222-222222222222";
const accountB = "33333333-3333-4333-8333-333333333333";
const accountC = "44444444-4444-4444-8444-444444444444";

function manualForm(overrides: Record<string, string | string[]> = {}) {
  const entries: Record<string, string | string[]> = {
    organizationId: orgId,
    entryDate: "2026-12-26",
    currency: "eur",
    description: "  Ajustement de test  ",
    idempotencyKey: "55555555-5555-4555-8555-555555555555",
    lineAccountId: [accountA, accountB],
    lineSide: ["debit", "credit"],
    lineAmount: ["10,25", "10.25"],
    lineMemo: ["Débit", "Crédit"],
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    for (const item of Array.isArray(value) ? value : [value]) form.append(key, item);
  }
  return form;
}

describe("parseManualJournalForm", () => {
  it("parses exact decimal amounts into integer minor units and normalizes currency", () => {
    const result = parseManualJournalForm(manualForm());
    expect(result).toEqual({
      ok: true,
      value: {
        organizationId: orgId,
        entryDate: "2026-12-26",
        currency: "EUR",
        description: "Ajustement de test",
        idempotencyKey: "55555555-5555-4555-8555-555555555555",
        lines: [
          { account_id: accountA, side: "debit", amount_minor: "1025", memo: "Débit" },
          { account_id: accountB, side: "credit", amount_minor: "1025", memo: "Crédit" },
        ],
      },
    });
  });

  it("handles zero-decimal XOF amounts and optional empty memos", () => {
    const result = parseManualJournalForm(manualForm({
      currency: "XOF",
      lineAmount: ["12500", "12500"],
      lineMemo: ["", ""],
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.lines[0].amount_minor).toBe("12500");
      expect(result.value.lines[0].memo).toBeNull();
    }
  });

  it("rejects unbalanced journals with a specific reason", () => {
    expect(parseManualJournalForm(manualForm({ lineAmount: ["10", "9.99"] }))).toEqual({
      ok: false,
      reason: "unbalanced",
    });
  });

  it("rejects invalid decimals, zero amounts, bad dates, bad UUIDs and excessive line counts", () => {
    expect(parseManualJournalForm(manualForm({ currency: "XOF", lineAmount: ["10.5", "10.5"] })).ok).toBe(false);
    expect(parseManualJournalForm(manualForm({ lineAmount: ["0", "0"] })).ok).toBe(false);
    expect(parseManualJournalForm(manualForm({ entryDate: "2026-02-30" })).ok).toBe(false);
    expect(parseManualJournalForm(manualForm({ organizationId: "not-a-uuid" })).ok).toBe(false);
    const manyAccounts = Array.from({ length: 25 }, () => accountA);
    expect(parseManualJournalForm(manualForm({
      lineAccountId: manyAccounts,
      lineSide: manyAccounts.map((_, i) => (i % 2 ? "credit" : "debit")),
      lineAmount: manyAccounts.map(() => "1"),
      lineMemo: manyAccounts.map(() => ""),
    })).ok).toBe(false);
  });

  it("enforces line array alignment and bounded memo/description lengths", () => {
    expect(parseManualJournalForm(manualForm({ lineSide: ["debit"] })).ok).toBe(false);
    expect(parseManualJournalForm(manualForm({ description: "ab" })).ok).toBe(false);
    expect(parseManualJournalForm(manualForm({ lineMemo: ["x".repeat(501), ""] })).ok).toBe(false);
  });
});

describe("parseCustomAccountForm and parseReversalForm", () => {
  it("validates custom account definitions", () => {
    const form = new FormData();
    form.set("organizationId", orgId);
    form.set("accountCode", "571100");
    form.set("accountName", "Mobile Money principal");
    form.set("accountClass", "5");
    form.set("accountType", "asset");
    form.set("normalSide", "debit");
    const parsed = parseCustomAccountForm(form);
    expect(parsed).toEqual({
      ok: true,
      value: {
        organizationId: orgId,
        code: "571100",
        name: "Mobile Money principal",
        accountClass: 5,
        type: "asset",
        normalSide: "debit",
      },
    });
    form.set("accountCode", "ABC");
    expect(parseCustomAccountForm(form).ok).toBe(false);
    form.set("accountCode", "571100");
    form.set("accountClass", "9");
    expect(parseCustomAccountForm(form).ok).toBe(false);
  });

  it("requires a real journal id, date and a meaningful reversal reason", () => {
    const form = new FormData();
    form.set("organizationId", orgId);
    form.set("journalId", accountC);
    form.set("entryDate", "2026-12-26");
    form.set("reason", "Correction doublon");
    expect(parseReversalForm(form).ok).toBe(true);
    form.set("reason", "x");
    expect(parseReversalForm(form).ok).toBe(false);
    form.set("reason", "Correction doublon");
    form.set("journalId", "bad");
    expect(parseReversalForm(form).ok).toBe(false);
  });
});

describe("parseAccountingFilters and buildTrialBalanceRows", () => {
  const balances = [
    { account_id: accountA, currency: "XOF", debit_total_minor: "500", credit_total_minor: "200", net_balance_minor: "300" },
    { account_id: accountA, currency: "EUR", debit_total_minor: "900", credit_total_minor: "100", net_balance_minor: "800" },
  ];
  const accounts = [
    { id: accountA, account_code: "411", account_name: "Clients", account_class: 4, account_type: "asset", is_active: true, is_postable: true },
    { id: accountB, account_code: "4111", account_name: "Clients export", account_class: 4, account_type: "asset", is_active: true, is_postable: true },
  ];

  it("whitelists currency and status URL parameters", () => {
    expect(parseAccountingFilters({ currency: "eur", status: "posted" }, "XOF")).toEqual({ currency: "EUR", status: "posted" });
    expect(parseAccountingFilters({ currency: "EUR;DROP", status: "draft" }, "XOF")).toEqual({ currency: "XOF", status: "all" });
  });

  it("never mixes currencies and fills accounts without movement with zero balances", () => {
    const xof = buildTrialBalanceRows(accounts, balances, "XOF");
    expect(xof.rows).toHaveLength(2);
    expect(xof.totalDebit).toBe(500n);
    expect(xof.totalCredit).toBe(200n);
    expect(xof.rows.find((r) => r.account_id === accountB)?.net_balance_minor).toBe("0");

    const eur = buildTrialBalanceRows(accounts, balances, "EUR");
    expect(eur.totalDebit).toBe(900n);
    expect(eur.totalCredit).toBe(100n);
    expect(eur.rows[0].net_balance_minor).toBe("800");
  });
});


describe("isEligibleAccountingMappingAccount", () => {
  const account = (account_class: number, account_type: string) => ({ account_class, account_type });

  it("requires class 4 liability for supplier payables and class 6 expense for supplier costs", () => {
    expect(isEligibleAccountingMappingAccount("supplier_payable", account(4, "liability"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("supplier_payable", account(5, "asset"))).toBe(false);
    expect(isEligibleAccountingMappingAccount("expense_cost", account(6, "expense"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("expense_cost", account(5, "asset"))).toBe(false);
  });

  it("keeps sales, tax and treasury mappings constrained to their accounting classes", () => {
    expect(isEligibleAccountingMappingAccount("customer_receivable", account(4, "asset"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("sales_revenue", account(7, "income"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("output_tax", account(4, "liability"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("bank", account(5, "asset"))).toBe(true);
    expect(isEligibleAccountingMappingAccount("bank", account(6, "expense"))).toBe(false);
  });
});
