import { describe, expect, it } from "vitest";
import { parseBankStatementPdfText } from "./bank-statement-pdf";

describe("bank statement PDF parser", () => {
  it("parses signed date-led rows without guessing their direction", () => {
    const result = parseBankStatementPdfText([
      "18/12/2026 Versement client +12 500",
      "19/12/2026 Frais de tenue de compte -250",
    ].join("\n"), "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows).toMatchObject([
      { transaction_date: "2026-12-18", description: "Versement client", direction: "in", amount_minor: "12500" },
      { transaction_date: "2026-12-19", description: "Frais de tenue de compte", direction: "out", amount_minor: "250" },
    ]);
  });

  it("parses explicit debit and credit columns while ignoring the balance column", () => {
    const result = parseBankStatementPdfText([
      "Date Libellé Débit Crédit Solde",
      "18/12/2026 Virement client 0,00 12500,00 45000,00",
      "19/12/2026 Frais bancaires 250,00 0,00 44750,00",
    ].join("\n"), "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows).toMatchObject([
      { direction: "in", amount_minor: "12500", description: "Virement client" },
      { direction: "out", amount_minor: "250", description: "Frais bancaires" },
    ]);
  });

  it("rejects unsigned amounts when the debit/credit meaning is ambiguous", () => {
    const result = parseBankStatementPdfText("18/12/2026 Opération 12500 45000", "XOF");
    expect(result.rows).toEqual([]);
    expect(result.errors[0]).toContain("ambigus");
  });

  it("rejects invalid dates and lines with no usable amount", () => {
    const result = parseBankStatementPdfText([
      "31/02/2026 Virement client +100",
      "18/12/2026 Paiement fournisseur",
    ].join("\n"), "XOF");
    expect(result.rows).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("rejects empty text and more than 2,000 statement rows", () => {
    expect(parseBankStatementPdfText("", "XOF").errors[0]).toContain("Aucun texte");
    const rows = Array.from({ length: 2001 }, (_, index) => "18/12/2026 Paiement -" + (index + 1)).join("\n");
    expect(parseBankStatementPdfText(rows, "XOF").errors[0]).toContain("2 000");
  });
});
