import { describe, expect, it } from "vitest";
import { contactSchema, salesDocumentSchema, salesPaymentSchema } from "./commercial";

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
