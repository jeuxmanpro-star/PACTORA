import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const pulseSection = readFileSync(new URL("./workspace-pulse-section.tsx", import.meta.url), "utf8");

describe("workspace dashboard financial streaming", () => {
  it("does not await payment, credit and refund detail before rendering the dashboard", () => {
    expect(dashboard).toContain('import { Suspense } from "react"');
    expect(dashboard).toContain("<Suspense fallback=");
    expect(dashboard).toContain("<WorkspacePulseSection");
    expect(dashboard).not.toContain('from("sales_payments")');
    expect(dashboard).not.toContain('from("sales_refunds")');
    expect(dashboard).not.toContain('eq("document_type", "credit_note")');
  });

  it("keeps all financial source reads parallel and computes the score in the streamed section", () => {
    expect(pulseSection).toContain("await Promise.all([");
    expect(pulseSection).toContain('from("sales_payments")');
    expect(pulseSection).toContain('from("sales_refunds")');
    expect(pulseSection).toContain('eq("document_type", "credit_note")');
    expect(pulseSection).toContain("calculateWorkspacePulse");
    expect(pulseSection).toContain("Aucun score incomplet n’est présenté.");
  });

  it("uses a one-row account existence check for onboarding instead of loading the Pulse account set", () => {
    expect(dashboard).toContain('from("cash_accounts").select("id")');
    expect(dashboard).toContain('.eq("currency", organization.currency_code)');
    expect(dashboard).toContain(".limit(1)");
    expect(dashboard).toContain("hasCashAccount: !cashAccountSetupError && (cashAccountSetupRows?.length ?? 0) > 0");
    expect(dashboard).not.toContain('select("id,currency,status")');
    expect(dashboard).not.toContain("accountsResult={");
  });

  it("loads active cash accounts inside the streamed Pulse section", () => {
    expect(pulseSection).toContain('from("cash_accounts").select("id,currency")');
    expect(pulseSection).toContain('.eq("organization_id", organizationId).eq("status", "active").limit(1001)');
    expect(pulseSection).toContain("const accountsTruncated = (accountRows?.length ?? 0) > 1000");
    expect(pulseSection).toContain("accountsError || accountsTruncated");
  });
  it("defers recent sales-document details while keeping onboarding to a one-row existence probe", () => {
    const pageStart = dashboard.indexOf("export default async function OrganizationPage");
    const parentRoute = dashboard.slice(pageStart);
    expect(parentRoute).toContain('from("sales_documents")');
    expect(parentRoute).toContain('.select("id")');
    expect(parentRoute).toContain(".limit(1)");
    expect(parentRoute).toContain("hasDocuments: !documentSetupError && (documentSetupRows?.length ?? 0) > 0");
    expect(parentRoute).not.toContain('select("id, document_number, document_type, status, issue_date, total_minor, currency")');
    expect(dashboard).toContain("async function RecentSalesDocumentsSection");
    expect(dashboard).toContain('.order("created_at", { ascending: false })');
    expect(dashboard).toContain(".limit(10)");
    expect(dashboard).toContain("<RecentSalesDocumentsSection");
    expect(dashboard).toContain('aria-label="Chargement des devis et factures récents"');
  });

});