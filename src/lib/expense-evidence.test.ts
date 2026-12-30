import { describe, expect, it } from "vitest";
import { EXPENSE_EVIDENCE_MAX_BYTES, expenseEvidenceExtension, isSupportedExpenseEvidence, sanitizeExpenseEvidenceFilename } from "./expense-evidence";

describe("expense evidence validation", () => {
  it("accepts real JPEG, PNG, WebP and PDF signatures", () => {
    expect(isSupportedExpenseEvidence("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0x00]))).toBe(true);
    expect(isSupportedExpenseEvidence("image/png", new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true);
    expect(isSupportedExpenseEvidence("image/webp", new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]))).toBe(true);
    expect(isSupportedExpenseEvidence("application/pdf", new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]))).toBe(true);
  });

  it("rejects a mismatched MIME, empty bytes and oversized evidence", () => {
    expect(isSupportedExpenseEvidence("image/png", new Uint8Array([37, 80, 68, 70, 45]))).toBe(false);
    expect(isSupportedExpenseEvidence("image/jpeg", new Uint8Array())).toBe(false);
    expect(isSupportedExpenseEvidence("application/pdf", new Uint8Array(EXPENSE_EVIDENCE_MAX_BYTES + 1))).toBe(false);
  });

  it("uses stable extensions and removes path/control characters from names", () => {
    expect(expenseEvidenceExtension("image/jpeg")).toBe("jpg");
    expect(sanitizeExpenseEvidenceFilename("../recu\u0000.pdf", "pdf")).toBe(".._recu_.pdf");
    expect(sanitizeExpenseEvidenceFilename("", "jpg")).toBe("justificatif.jpg");
  });
});
