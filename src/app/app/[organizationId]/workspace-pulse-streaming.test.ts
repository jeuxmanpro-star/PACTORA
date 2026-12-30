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

  it("preserves the real account setup signal without waiting for receivable details", () => {
    expect(dashboard).toContain('hasCashAccount: (pulseAccounts ?? []).some((account) => account.currency === pulseCurrency)');
  });
});
