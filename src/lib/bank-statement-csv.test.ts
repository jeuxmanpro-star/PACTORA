import { describe, expect, it } from "vitest";
import { parseBankStatementCsv } from "./bank-statement-csv";

describe("bank statement CSV parser", () => {
  it("detects semicolon delimiters without counting separators inside quoted descriptions", () => {
    const result = parseBankStatementCsv(
      'Date;Libellé;Sens;Montant;Référence\n18/12/2026;"Achat; fournitures";Sortie;1250;REF-1',
      "XOF",
    );
    expect(result.delimiter).toBe(";");
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      transaction_date: "2026-12-18",
      description: "Achat; fournitures",
      direction: "out",
      amount_minor: "1250",
      external_reference: "REF-1",
    });
  });

  it("supports escaped quotes, commas and multiline quoted descriptions", () => {
    const result = parseBankStatementCsv(
      'date,description,direction,amount\n2026-12-18,"Paiement ""urgent"",\nvalidé",in,12.50',
      "EUR",
    );
    expect(result.errors).toEqual([]);
    expect(result.rows[0]?.description).toBe('Paiement "urgent",\nvalidé');
    expect(result.rows[0]?.amount_minor).toBe("1250");
  });

  it("recognizes common bank value-date and booking-date headers with UTF-8 BOM", () => {
    const valueDate = parseBankStatementCsv(
      '\uFEFFValue Date;Description;Debit;Credit;Reference\\n2026-12-18;Supplier transfer;1250;;BANK-01',
      "XOF",
    );
    expect(valueDate.errors).toEqual([]);
    expect(valueDate.rows[0]).toMatchObject({
      transaction_date: "2026-12-18",
      description: "Supplier transfer",
      direction: "out",
      amount_minor: "1250",
      external_reference: "BANK-01",
    });

    const bookingDate = parseBankStatementCsv(
      "Booking Date,Description,Direction,Amount\\n2026-12-19,Customer receipt,in,2500",
      "XOF",
    );
    expect(bookingDate.errors).toEqual([]);
    expect(bookingDate.rows[0]?.transaction_date).toBe("2026-12-19");
  });

  it("supports debit-credit bank layouts and infers direction from one populated amount", () => {
    const result = parseBankStatementCsv(
      "date,description,debit,credit\n2026-12-18,Frais,250,\n2026-12-18,Virement,,900",
      "XOF",
    );
    expect(result.errors).toEqual([]);
    expect(result.rows.map(row => [row.direction, row.amount_minor])).toEqual([["out", "250"], ["in", "900"]]);
  });

  it("rejects malformed quoted fields and invalid calendar dates", () => {
    const malformed = parseBankStatementCsv(
      'date,description,direction,amount\n2026-12-18,"champ"cassé,in,10',
      "XOF",
    );
    expect(malformed.errors).toContain("Caractère inattendu après un champ entre guillemets.");

    const invalidDate = parseBankStatementCsv(
      "date,description,direction,amount\n31/02/2026,Test,in,10",
      "XOF",
    );
    expect(invalidDate.errors.some(error => error.includes("date invalide"))).toBe(true);
  });

  it("rejects duplicate references and precision unsupported by the account currency", () => {
    const duplicates = parseBankStatementCsv(
      "date,description,direction,amount,reference\n2026-12-18,A,in,10,REF\n2026-12-18,B,in,20,ref",
      "XOF",
    );
    expect(duplicates.errors.some(error => error.includes("Référence répétée"))).toBe(true);

    const precision = parseBankStatementCsv(
      "date,description,direction,amount\n2026-12-18,A,in,10.5",
      "XOF",
    );
    expect(precision.errors.some(error => error.includes("montant invalide"))).toBe(true);
  });

  it("rejects batches larger than 2,000 data rows before submission", () => {
    const rows = Array.from({ length: 2001 }, (_, index) => `2026-12-18,Row ${index},in,1`).join("\n");
    const result = parseBankStatementCsv(`date,description,direction,amount\n${rows}`, "XOF");
    expect(result.rows).toHaveLength(0);
    expect(result.errors).toContain("Le fichier dépasse la limite de 2 000 lignes.");
  });
});
