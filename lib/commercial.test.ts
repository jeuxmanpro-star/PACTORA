import { describe, expect, it } from "vitest";
import { calculateSalesTotals, contactSchema, salesDocumentSchema, salesPaymentSchema } from "./commercial";

describe("commercial domain validation", () => {
  it("normalizes a valid customer contact", () => {
    expect(contactSchema.parse({ kind: "customer", displayName: "  Acme SARL  " }).displayName).toBe("Acme SARL");
  });
  it("rejects malformed contact email", () => {
    expect(contactSchema.safeParse({ kind: "supplier", displayName: "Fournisseur", email: "not-an-email" }).success).toBe(false);
  });
  it("accepts XOF without assuming decimal cents", () => {
    expect(salesDocumentSchema.parse({ documentNumber: "FAC-2026-0001", documentType: "invoice", issueDate: "2026-12-13", currency: "XOF", subtotalMinor: 10000, taxMinor: 0, totalMinor: 10000 }).currency).toBe("XOF");
  });
  it("rejects inconsistent document totals", () => {
    expect(salesDocumentSchema.safeParse({ documentNumber: "DEV-001", documentType: "quote", issueDate: "2026-12-13", subtotalMinor: 10000, taxMinor: 1800, totalMinor: 10000 }).success).toBe(false);
  });
  it("rejects due dates before issue dates", () => {
    expect(salesDocumentSchema.safeParse({ documentNumber: "FAC-002", documentType: "invoice", issueDate: "2026-12-13", dueDate: "2026-12-12", subtotalMinor: 1000, taxMinor: 0, totalMinor: 1000 }).success).toBe(false);
  });
  it("rejects zero-value payments", () => {
    expect(salesPaymentSchema.safeParse({ amountMinor: 0, currency: "XOF", paymentDate: "2026-12-13", method: "mobile_money" }).success).toBe(false);
  });
});

describe("exact commercial calculations", () => {
  it("calculates quantities, line tax and totals using integer arithmetic", () => {
    const result = calculateSalesTotals([
      { description: "Prestation", quantityMilli: 1500, unitPriceMinor: 1000, taxRateBasisPoints: 1800 },
      { description: "Transport", quantityMilli: 1000, unitPriceMinor: 500, taxRateBasisPoints: 0 },
    ]);
    expect(result.subtotalMinor).toBe(2000);
    expect(result.taxMinor).toBe(270);
    expect(result.totalMinor).toBe(2270);
  });
  it("rounds half up at the smallest currency unit", () => {
    const result = calculateSalesTotals([{ description: "Item", quantityMilli: 1, unitPriceMinor: 500, taxRateBasisPoints: 0 }]);
    expect(result.subtotalMinor).toBe(1);
  });
  it("rejects empty documents and unsafe amounts", () => {
    expect(() => calculateSalesTotals([])).toThrow();
    expect(() => calculateSalesTotals([{ description: "Huge", quantityMilli: 1_000_000_000, unitPriceMinor: Number.MAX_SAFE_INTEGER, taxRateBasisPoints: 0 }])).toThrow(RangeError);
  });
});
