import { describe, expect, it } from "vitest";
import { parseBankStatementCsv } from "./bank-statement-csv";

describe("parseBankStatementCsv", () => {
  it("detects semicolon-delimited French exports and preserves quoted delimiters", () => {
    const result = parseBankStatementCsv('Date;Libellé;Débit;Crédit\r\n2026-12-01;"Virement; client";0;12500');
    expect(result.delimiter).toBe(";");
    expect(result.headers).toEqual(["Date", "Libellé", "Débit", "Crédit"]);
    expect(result.rows[0]).toEqual(["2026-12-01", "Virement; client", "0", "12500"]);
  });

  it("supports escaped quotes and multiline quoted descriptions", () => {
    const result = parseBankStatementCsv('Date,Description,Montant\n2026-12-01,"A ""client""\ntransfert",12.50');
    expect(result.rows[0][1]).toBe('A "client"\ntransfert');
  });

  it("removes a UTF-8 BOM and ignores blank lines", () => {
    const result = parseBankStatementCsv('\uFEFFDate;Montant\n\n2026-12-01;10\n');
    expect(result.headers).toEqual(["Date", "Montant"]);
    expect(result.rows).toHaveLength(1);
  });

  it("rejects ambiguous delimiter detection", () => {
    expect(() => parseBankStatementCsv("Date,Debit;Credit\n2026-12-01,1;2")).toThrow(/ambigu/i);
  });

  it("rejects malformed quoting and inconsistent row widths", () => {
    expect(() => parseBankStatementCsv('Date,Montant\n2026-12-01,"10')).toThrow(/guillemets/i);
    expect(() => parseBankStatementCsv("Date,Montant\n2026-12-01,10,extra")).toThrow(/colonnes/i);
  });

  it("rejects quotes embedded in unquoted fields and trailing data after quoted fields", () => {
    expect(() => parseBankStatementCsv('Date,Description\n2026-12-01,client "VIP"')).toThrow(/guillemet/i);
    expect(() => parseBankStatementCsv('Date,Description\n2026-12-01,"client"extra')).toThrow(/après un champ/i);
  });

  it("rejects duplicate headers and configured row limits", () => {
    expect(() => parseBankStatementCsv("Date,date\n2026-12-01,2026-12-02")).toThrow(/double/i);
    expect(() => parseBankStatementCsv("Date,Montant\n2026-12-01,10\n2026-12-02,20", ",", { maxRows: 1 })).toThrow(/trop de lignes/i);
  });
});
