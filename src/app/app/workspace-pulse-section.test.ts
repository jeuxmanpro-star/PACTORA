import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./[organizationId]/workspace-pulse-section.tsx", import.meta.url), "utf8");

describe("workspace Pulse contract signal reads", () => {
  it("uses bounded sentinel reads rather than exact-count scans", () => {
    expect(source).toContain('.order("due_date", { ascending: true }).limit(501)');
    expect(source).toContain('.eq("organization_id", organizationId).eq("status", "active").limit(501)');
    expect(source).not.toContain('count: "exact"');
    expect(source).toContain("(obligations?.length ?? 0) > 500");
    expect(source).toContain("(contracts?.length ?? 0) > 500");
  });

  it("keeps the two contract sources scoped to the active organization", () => {
    const obligationsQuery = source.slice(source.indexOf('from("contract_obligations")'), source.indexOf('from("contracts")'));
    const contractsStart = source.indexOf('from("contracts")');
    const contractsQuery = source.slice(contractsStart, source.indexOf("]);", contractsStart));
    expect(obligationsQuery).toContain('.eq("organization_id", organizationId)');
    expect(contractsQuery).toContain('.eq("organization_id", organizationId)');
  });

  it("does not pass contract sentinel rows into the signal engine", () => {
    expect(source).toContain("obligations: (obligations ?? []).slice(0, 500)");
    expect(source).toContain("contracts: (contracts ?? []).slice(0, 500)");
  });

  it("bounds payment, credit and refund reads with one sentinel row", () => {
    expect(source).toContain("const LEDGER_ROW_LIMIT = 1000");
    expect(source).toContain(".limit(LEDGER_ROW_LIMIT + 1)");
    expect(source.match(/\.limit\(LEDGER_ROW_LIMIT \+ 1\)/g)).toHaveLength(3);
    expect(source).toContain("const ledgerOverflow =");
    expect(source).toContain("|| ledgerOverflow");
  });

  it("keeps the invoice sentinel out of ledger fan-out and Pulse calculations", () => {
    expect(source).toContain("const invoicesTruncated = (invoices?.length ?? 0) > 2000");
    expect(source).toContain("const invoiceRows = (invoices ?? []).slice(0, 2000)");
    expect(source).toContain("const invoiceIds = invoiceRows.map((invoice) => invoice.id)");
    expect(source).toContain("|| invoicesTruncated ||");
  });

  it("never calculates the displayed pulse from sentinel ledger rows", () => {
    expect(source).toContain("payments: (payments ?? []).slice(0, LEDGER_ROW_LIMIT)");
    expect(source).toContain("credits: (credits ?? []).slice(0, LEDGER_ROW_LIMIT)");
    expect(source).toContain("refunds: (refunds ?? []).slice(0, LEDGER_ROW_LIMIT)");
    expect(source).toContain("Aucun score incomplet n’est présenté.");
  });


  it("loads active cash accounts inside the deferred boundary with a sentinel row", () => {
    expect(source).toContain('from("cash_accounts").select("id,currency")');
    expect(source).toContain('.eq("organization_id", organizationId).eq("status", "active").limit(1001)');
    expect(source).toContain("const accountsTruncated = (accountRows?.length ?? 0) > 1000");
    expect(source).toContain("const accounts = (accountRows ?? []).slice(0, 1000)");
    expect(source).toContain("accountsError || accountsTruncated");
  });

  it("normalizes nullable Supabase source rows before calculating Pulse", () => {
    expect(source).toContain("const balanceRows = balances ?? []");
    expect(source).toContain("const opportunityRows = opportunities ?? []");
    expect(source).toContain("balances: balanceRows");
    expect(source).toContain("opportunities: opportunityRows");
  });

});
