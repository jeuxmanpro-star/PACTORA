import { describe, expect, it } from "vitest";
import { extractReceiptData, formatReceiptAmountInput, getReceiptAmountSuggestion } from "./receipt-extraction";

describe("receipt extraction", () => {
  it("requires real OCR engine confidence before suggesting an accounting amount", () => {
    const weak = extractReceiptData(["MARCHAND", "TOTAL TTC 10 000 FCFA"], "XOF", 42);
    const unknown = extractReceiptData(["MARCHAND", "TOTAL TTC 10 000 FCFA"], "XOF");
    const strong = extractReceiptData(["MARCHAND", "TOTAL TTC 10 000 FCFA"], "XOF", 91);
    expect(weak.ocrConfidence).toBe(42);
    expect(getReceiptAmountSuggestion(weak)).toBeNull();
    expect(getReceiptAmountSuggestion(unknown)).toBeNull();
    expect(getReceiptAmountSuggestion(strong)).toEqual({ amountMinor: 10000, taxRate: "0" });
  });


  it("extracts a Burkina Faso receipt dynamically from OCR text", () => {
    const result = extractReceiptData([
      "SUPERMARCHE DU CENTRE",
      "OUAGADOUGOU",
      "FACTURE N°: AB-2026-0042",
      "Date: 27/12/2026",
      "Riz 5kg 4 500",
      "Huile 1L 2 000",
      "SOUS-TOTAL 6 500",
      "TVA 0",
      "TOTAL TTC 6 500 FCFA",
    ], "XOF");
    expect(result.merchant?.value).toBe("SUPERMARCHE DU CENTRE");
    expect(result.date?.value).toBe("2026-12-27");
    expect(result.receiptNumber?.value).toBe("AB-2026-0042");
    expect(result.currency.value).toBe("XOF");
    expect(result.subtotalMinor?.value).toBe(6500);
    expect(result.totalMinor?.value).toBe(6500);
    expect(result.totalMinor?.confidence).toBeGreaterThan(0.9);
    expect(result.items.map(item => item.value)).toEqual([
      { description: "Riz 5kg", amountMinor: 4500 },
      { description: "Huile 1L", amountMinor: 2000 },
    ]);
  });

  it("extracts item candidates from arbitrary receipt lines without treating totals or tax as items", () => {
    const result = extractReceiptData([
      "BOUTIQUE DU MARCHE",
      "Savon 3 unités 1 500",
      "Lait entier 2L 2 250",
      "SOUS-TOTAL 3 750",
      "TVA 0",
      "TOTAL TTC 3 750 FCFA",
      "TEL: 70 00 00 00",
    ], "XOF");
    expect(result.items.map(item => item.value)).toEqual([
      { description: "Savon 3 unités", amountMinor: 1500 },
      { description: "Lait entier 2L", amountMinor: 2250 },
    ]);
    expect(result.items.every(item => item.confidence < 0.8)).toBe(true);
  });

  it("does not confuse subtotal or tax rows with the payable total", () => {
    const result = extractReceiptData([
      "EPICERIE TEST",
      "SOUS-TOTAL 4 500",
      "TVA 500",
      "TOTAL HT 4 500",
      "TOTAL TTC 5 000 FCFA",
    ], "XOF");
    expect(result.subtotalMinor?.value).toBe(4500);
    expect(result.taxMinor?.value).toBe(500);
    expect(result.totalMinor?.value).toBe(5000);
  });

  it("supports decimal currencies and mixed thousands/decimal separators", () => {
    const result = extractReceiptData([
      "MARCHAND TEST",
      "DATE 2026-05-03",
      "TOTAL EUR 1.234,56",
    ], "XOF");
    expect(result.currency.value).toBe("EUR");
    expect(result.totalMinor?.value).toBe(123456);
    expect(formatReceiptAmountInput(123456, "EUR")).toBe("1234.56");
  });

  it("does not mistake phone numbers or dates for totals", () => {
    const result = extractReceiptData([
      "BOUTIQUE TEST",
      "TEL: 70 00 00 00",
      "Date: 03/04/2026",
      "Merci de votre visite",
    ], "XOF");
    expect(result.totalMinor).toBeNull();
    expect(result.date?.value).toBe("2026-04-03");
  });

  it("never treats an invoice or receipt reference as a payable amount", () => {
    const result = extractReceiptData([
      "MAGASIN DU QUARTIER",
      "FACTURE N°: AB-2026-0042",
      "Date: 27/12/2026",
    ], "XOF");
    expect(result.receiptNumber?.value).toBe("AB-2026-0042");
    expect(result.totalMinor).toBeNull();
  });

  it("uses the organization currency only as an explicit low-confidence fallback", () => {
    const result = extractReceiptData(["MAGASIN", "TOTAL 2500"], "XOF", 92);
    expect(result.currency).toMatchObject({ value: "XOF", confidence: 0.35 });
    expect(result.totalMinor?.value).toBe(2500);
  });

  it("only auto-suggests amounts with explicit currency and consistent totals", () => {
    const result = extractReceiptData([
      "SUPERMARCHE TEST",
      "SOUS-TOTAL 10 000",
      "TVA 1 800",
      "TOTAL TTC 11 800 FCFA",
    ], "XOF", 92);
    expect(getReceiptAmountSuggestion(result)).toEqual({ amountMinor: 10000, taxRate: "18" });
  });

  it("does not auto-suggest low-confidence OCR fallback amounts", () => {
    const result = extractReceiptData(["BOUTIQUE TEST", "ARTICLE 2500"], "XOF", 92);
    expect(result.totalMinor?.confidence).toBeLessThan(0.85);
    expect(getReceiptAmountSuggestion(result)).toBeNull();
  });

  it("does not infer a receipt currency from the organization default for auto-prefill", () => {
    const result = extractReceiptData(["MAGASIN", "TOTAL 2500"], "XOF");
    expect(result.currency.confidence).toBe(0.35);
    expect(getReceiptAmountSuggestion(result)).toBeNull();
  });

  it("rejects a subtotal and tax that do not reconcile to the printed total", () => {
    const result = extractReceiptData([
      "MARCHAND TEST",
      "SOUS-TOTAL 10 000",
      "TVA 1 800",
      "TOTAL TTC 12 000 FCFA",
    ], "XOF", 92);
    expect(getReceiptAmountSuggestion(result)).toBeNull();
  });

  it("calibrates each extracted field with the OCR confidence of its source line", () => {
    const weakTotal = extractReceiptData(
      ["SUPERMARCHE", "TOTAL TTC 10 000 FCFA"],
      "XOF",
      96,
      [94, 38],
    );
    const strongTotal = extractReceiptData(
      ["SUPERMARCHE", "TOTAL TTC 10 000 FCFA"],
      "XOF",
      96,
      [94, 93],
    );

    expect(weakTotal.merchant?.confidence).toBe(0.62);
    expect(weakTotal.totalMinor?.confidence).toBe(0.38);
    expect(getReceiptAmountSuggestion(weakTotal)).toBeNull();
    expect(strongTotal.totalMinor?.confidence).toBe(0.93);
    expect(getReceiptAmountSuggestion(strongTotal)).toEqual({ amountMinor: 10000, taxRate: "0" });
  });

  it("rejects invalid calendar dates", () => {
    const result = extractReceiptData(["MARCHE", "Date: 31/02/2026", "TOTAL 1000"], "XOF");
    expect(result.date).toBeNull();
  });
});
