import { describe, expect, it } from "vitest";
import { parseBankStatementFile } from "./bank-statement-formats";

describe("bank statement multi-format parser", () => {
  it("parses OFX/QFX signed transactions and FITID references", () => {
    const result = parseBankStatementFile("<OFX><BANKTRANLIST>\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261218000000<FITID>FIT-001<NAME>Client receipt<TRNAMT>12500.00</STMTTRN>\n<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261219000000<FITID>FIT-002<NAME>Supplier payment<TRNAMT>-2500.00</STMTTRN>\n</BANKTRANLIST></OFX>", "statement.qfx", "XOF");
    expect(result.errors).toEqual([]);
    expect(result.detectedProfile).toContain("OFX");
    expect(result.rows.map(row => [row.transaction_date, row.direction, row.amount_minor, row.external_reference])).toEqual([
      ["2026-12-18", "in", "12500", "FIT-001"], ["2026-12-19", "out", "2500", "FIT-002"],
    ]);
  });
  it("parses SWIFT MT940 comma decimals and references", () => {
    const result = parseBankStatementFile(":20:STATEMENT\n:25:ACCOUNT\n:60F:C261218XOF1000,00\n:61:261218C1250,00NTRF//REF-01\n:86:Versement client\n:61:261219D250,00NTRF//REF-02\n:86:Frais de tenue de compte\n:62F:C261219XOF2000,00", "bank.mt940", "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows).toMatchObject([
      { transaction_date: "2026-12-18", direction: "in", amount_minor: "1250", external_reference: "REF-01", description: "Versement client" },
      { transaction_date: "2026-12-19", direction: "out", amount_minor: "250", external_reference: "REF-02", description: "Frais de tenue de compte" },
    ]);
  });
  it("parses CAMT.053 XML with namespace prefixes and validates currency", () => {
    const xml = '<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="XOF">1250</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-12-18</Dt></BookgDt><NtryRef>CAMT-01</NtryRef><AddtlNtryInf>Encaissement client</AddtlNtryInf></Ntry></Stmt></BkToCstmrStmt></Document>';
    const result = parseBankStatementFile(xml, "statement.xml", "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ transaction_date: "2026-12-18", direction: "in", amount_minor: "1250", external_reference: "CAMT-01", description: "Encaissement client" });
  });
  it("refuses XML entity declarations and mismatched statement currencies", () => {
    const unsafe = parseBankStatementFile("<!DOCTYPE x [<!ENTITY e SYSTEM 'file:///etc/passwd'>]><Document/>", "statement.xml", "XOF");
    expect(unsafe.errors[0]).toContain("DOCTYPE/ENTITY");
    const mismatch = parseBankStatementFile(":60F:C261218EUR100,00\n:61:261218C100,00NTRF//A\n:86:Test", "statement.mt940", "XOF");
    expect(mismatch.errors[0]).toContain("EUR");
  });
  it("rejects duplicate transaction identifiers", () => {
    const source = "<OFX><BANKTRANLIST>\n<STMTTRN><DTPOSTED>20261218000000<FITID>DUP<NAME>First<TRNAMT>10.00</STMTTRN>\n<STMTTRN><DTPOSTED>20261218000000<FITID>DUP<NAME>Second<TRNAMT>20.00</STMTTRN>\n</BANKTRANLIST></OFX>";
    const result = parseBankStatementFile(source, "duplicate.ofx", "XOF");
    expect(result.rows).toEqual([]);
    expect(result.errors.some(error => error.includes("Référence répétée"))).toBe(true);
  });
  it("keeps CSV support through the unified entry point", () => {
    const result = parseBankStatementFile("date,description,direction,amount\n2026-12-18,Receipt,in,100", "statement.csv", "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows[0]?.amount_minor).toBe("100");
  });
  it("rejects an OFX statement whose declared currency differs from the selected account", () => {
    const result = parseBankStatementFile("<OFX><CURDEF>EUR<BANKTRANLIST><STMTTRN><DTPOSTED>20261218000000<FITID>1<TRNAMT>10.00</STMTTRN></BANKTRANLIST></OFX>", "statement.ofx", "XOF");
    expect(result.rows).toEqual([]);
    expect(result.errors[0]).toContain("EUR");
  });
  it("detects a statement by content rather than trusting a misleading extension", () => {
    const result = parseBankStatementFile("date,description,direction,amount\\n2026-12-18,Receipt,in,100", "statement.ofx", "XOF");
    expect(result.errors).toEqual([]);
    expect(result.rows[0]?.description).toBe("Receipt");
  });
});
