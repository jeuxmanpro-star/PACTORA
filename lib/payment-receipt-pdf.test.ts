import { describe, expect, it } from "vitest";
import { formatMinorAmount } from "./money";
import { encodeWinAnsiHex, generatePaymentReceiptPdf } from "./payment-receipt-pdf";

const receipt = {
  receiptNumber: "REC-2026-00001",
  issueDate: "2026-12-17",
  amountMinor: "125000",
  currency: "XOF",
  paymentMethod: "mobile_money",
  paymentReference: "OM-REF-123",
  documentNumber: "FAC-2026-0042",
  organizationName: "Établissements Ouédraogo",
  payerName: "Aïcha Zongo",
  payerEmail: "aicha@example.test",
  payerPhone: "+22670000000",
  payerAddress: "Ouagadougou, Burkina Faso",
  paymentRecordedAt: "2026-12-17T10:30:00.000Z",
  issuedAt: "2026-12-17T10:31:00.000Z",
};

describe("payment receipt PDF", () => {
  it("encodes French characters using WinAnsi bytes", () => {
    expect(encodeWinAnsiHex("Éàç €")).toBe("C9E0E72080");
  });

  it("generates a valid single-page PDF with receipt identity and xref", () => {
    const bytes = generatePaymentReceiptPdf(receipt);
    const pdf = Buffer.from(bytes).toString("binary");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("/Type /Catalog");
    expect(pdf).toContain("/Count 1");
    expect(pdf).toContain("startxref");
    expect(pdf).toContain("%%EOF");
    expect(pdf).toContain(encodeWinAnsiHex("REC-2026-00001"));
    expect(pdf).toContain(encodeWinAnsiHex("Établissements Ouédraogo"));
    expect(pdf).toContain(encodeWinAnsiHex(formatMinorAmount(125000n, "XOF")));
  });

  it("keeps text injection inside PDF hex strings", () => {
    const pdf = Buffer.from(generatePaymentReceiptPdf({
      ...receipt,
      payerName: "Client ) Tj ET ( /OpenAction",
    })).toString("binary");
    expect(pdf).not.toContain("Client ) Tj ET ( /OpenAction");
    expect(pdf).toContain(encodeWinAnsiHex("Client ) Tj ET ( /OpenAction"));
  });
});
