import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./[documentId]/page.tsx", import.meta.url), "utf8");

describe("document financial integrity", () => {
  it("scopes payment history to the current organization and captures query failures", () => {
    expect(page).toContain('.eq("sales_document_id", documentId).eq("organization_id", organizationId)');
    expect(page).toContain("{ data: payments, error: paymentsError }");
    expect(page).toContain("{ data: creditNotes, error: creditNotesError }");
    expect(page).toContain("{ data: refunds, error: refundsError }");
  });

  it("withholds net balances and payment operations unless all finance inputs are verified", () => {
    expect(page).toContain("const financialDataReady = canManageOperations && !paymentsError && !creditNotesError && !refundsError");
    expect(page).toContain("financialDataReady ? formatMinorAmount");
    expect(page).toContain("&& financialDataReady && canManageOperations");
    expect(page).toContain("Les données financières n’ont pas pu être vérifiées");
  });

  it("does not present failed financial queries as empty payment or refund history", () => {
    expect(page).toContain("paymentsError ? <p className=\"auth-error\" role=\"alert\">");
    expect(page).toContain("refundsError ? <p className=\"auth-error\" role=\"alert\">");
    expect(page).toContain("creditNotesError ? <p className=\"auth-error\" role=\"alert\">");
  });
});
