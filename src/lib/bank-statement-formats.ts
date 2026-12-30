import { currencyFractionDigits } from "./money";
import { parseBankStatementCsv, type BankStatementCsvParseResult, type ImportedStatementRow } from "./bank-statement-csv";

function validDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}
function isoDate(value: string): string | null {
  const m = value.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  return m ? validDate(m[1] + "-" + m[2] + "-" + m[3]) : null;
}
function shortDate(value: string): string | null {
  const m = value.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  return validDate((year >= 70 ? 1900 + year : 2000 + year) + "-" + m[2] + "-" + m[3]);
}
function magnitude(rawValue: string, currency: string, comma = false): string | null {
  const raw = rawValue.trim().replace(/[\u00a0\u202f\s']/g, "");
  if (!raw || /^[+-]/.test(raw) || !/[0-9]/.test(raw)) return null;
  const digits = currencyFractionDigits(currency);
  const separator = comma ? "," : ".";
  if ((comma && raw.includes(".")) || (!comma && raw.includes(","))) return null;
  const parts = raw.split(separator);
  if (parts.length > 2 || parts.some(part => part !== "" && !/^\d+$/.test(part))) return null;
  const whole = parts[0], fraction = parts[1] ?? "";
  if (!/^\d+$/.test(whole) || fraction.length > digits) {
    if (!(digits === 0 && fraction.length > 0 && /^0+$/.test(fraction))) return null;
  }
  const factor = 10n ** BigInt(digits);
  const minor = BigInt(whole) * factor + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  return minor > 0n && minor <= 9_000_000_000_000_000_000n ? minor.toString() : null;
}
function decodeXml(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const n = Number(code); return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const n = parseInt(code, 16); return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
    })
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
}
function xmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp("<(?:[\\w.-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?" + tag + "\\s*>", "i"));
  return m ? decodeXml(m[1].replace(/<[^>]+>/g, " ")) : "";
}
function xmlBlock(block: string, tag: string): string {
  return block.match(new RegExp("<(?:[\\w.-]+:)?" + tag + "\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?" + tag + "\\s*>", "i"))?.[1] ?? "";
}
function empty(message: string, profile: string): BankStatementCsvParseResult {
  return { rows: [], errors: [message], delimiter: "", detectedProfile: profile };
}
function checkDuplicates(rows: ImportedStatementRow[], errors: string[]): void {
  const refs = new Set<string>(), keys = new Set<string>();
  for (const row of rows) {
    if (row.external_reference) {
      const ref = row.external_reference.toLocaleLowerCase("en");
      if (refs.has(ref)) errors.push("Référence répétée dans le fichier : " + row.external_reference + ".");
      refs.add(ref);
    }
    if (keys.has(row.source_line_key)) errors.push("Ligne source répétée dans le fichier : " + row.source_line_key + ".");
    keys.add(row.source_line_key);
  }
}
function parseOfx(source: string, currency: string): BankStatementCsvParseResult {
  const errors: string[] = [], rows: ImportedStatementRow[] = [];
  const currencyMatch = source.match(/<CURDEF>([^<]*)/i);
  if (currencyMatch && currencyMatch[1].trim().toUpperCase() !== currency) return empty("La devise OFX (" + currencyMatch[1].trim().toUpperCase() + ") diffère de celle du compte (" + currency + ").", "OFX / QFX");
  const blocks = [...source.matchAll(/<STMTTRN\b[^>]*>([\s\S]*?)(?=<\/STMTTRN\s*>|<STMTTRN\b|<\/BANKTRANLIST\s*>)/gi)];
  if (!blocks.length) return empty("Aucune transaction OFX (STMTTRN) reconnue.", "OFX / QFX");
  if (blocks.length > 2000) return empty("Le fichier dépasse la limite de 2 000 lignes.", "OFX / QFX");
  const val = (block: string, tag: string) => block.match(new RegExp("<" + tag + "\\s*>([^<\\r\\n]*)", "i"))?.[1]?.trim() ?? "";
  blocks.forEach((item, index) => {
    const block = item[1], date = isoDate(val(block, "DTPOSTED")), raw = val(block, "TRNAMT");
    const amount = magnitude(raw.replace(/^[+-]/, ""), currency);
    const sign = raw.startsWith("-") ? -1 : 1;
    const fitId = val(block, "FITID"), name = val(block, "NAME"), memo = val(block, "MEMO");
    const description = ([name, memo].filter(Boolean).join(" · ") || fitId || "Opération bancaire").slice(0, 500);
    if (!date || !amount || !sign || !description) { errors.push("Transaction OFX " + (index + 1) + " : date, montant signé ou libellé invalide."); return; }
    rows.push({ transaction_date: date, description, external_reference: fitId ? fitId.slice(0, 160) : null,
      direction: sign > 0 ? "in" : "out", amount_minor: amount, currency,
      source_line_key: ("ofx-" + (fitId || (index + 1) + "-" + date + "-" + amount)).slice(0, 160) });
  });
  checkDuplicates(rows, errors);
  return { rows: errors.length ? [] : rows, errors, delimiter: "", detectedProfile: "Relevé OFX / QFX" };
}
function parseMt940(source: string, currency: string): BankStatementCsvParseResult {
  const errors: string[] = [], rows: ImportedStatementRow[] = [];
  const currencyMatch = source.match(/^:60[FM]:[CD]\d{6}([A-Z]{3})/m) ?? source.match(/^:62[FM]:[CD]\d{6}([A-Z]{3})/m);
  if (currencyMatch && currencyMatch[1] !== currency) return empty("La devise du relevé MT940 (" + currencyMatch[1] + ") diffère de celle du compte (" + currency + ").", "SWIFT MT940");
  const lines = source.replace(/\r/g, "").split("\n");
  let current: { date: string; direction: "in" | "out"; amount: string; reference: string | null; description: string; line: number } | null = null;
  const finish = () => {
    if (!current) return;
    if (!current.description.trim()) current.description = current.reference ?? "Opération bancaire";
    rows.push({ transaction_date: current.date, description: current.description.slice(0, 500),
      external_reference: current.reference, direction: current.direction, amount_minor: current.amount, currency,
      source_line_key: ("mt940-" + (current.reference || current.line + "-" + current.date + "-" + current.amount)).slice(0, 160) });
    current = null;
  };
  lines.forEach((line, index) => {
    if (line.startsWith(":61:")) {
      finish();
      const m = line.match(/^:61:(\d{6})(?:\d{4})?([CD])R?(\d+(?:,\d+)?)(?:[A-Z0-9]{1,4})?(?:\/\/([^\s]+))?/);
      if (!m) { errors.push("Ligne MT940 " + (index + 1) + " : mouvement :61: non reconnu."); return; }
      const date = shortDate(m[1]), amount = magnitude(m[3], currency, true);
      if (!date || !amount) { errors.push("Ligne MT940 " + (index + 1) + " : date ou montant invalide."); return; }
      current = { date, direction: m[2] === "C" ? "in" : "out", amount,
        reference: m[4]?.slice(0, 160) ?? null, description: "", line: index + 1 };
    } else if (current && line.startsWith(":86:")) current.description = line.slice(4).trim();
    else if (current && line && !line.startsWith(":")) current.description = (current.description + " " + line.trim()).trim();
  });
  finish();
  if (!rows.length && !errors.length) return empty("Aucune transaction :61: reconnue dans le relevé MT940.", "SWIFT MT940");
  if (rows.length > 2000) return empty("Le fichier dépasse la limite de 2 000 lignes.", "SWIFT MT940");
  checkDuplicates(rows, errors);
  return { rows: errors.length ? [] : rows, errors, delimiter: "", detectedProfile: "Relevé SWIFT MT940" };
}
function parseCamt053(source: string, currency: string): BankStatementCsvParseResult {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) return empty("Le relevé XML contient une déclaration DOCTYPE/ENTITY interdite.", "ISO 20022 CAMT.053");
  const entries = [...source.matchAll(/<(?:[\w.-]+:)?Ntry\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?Ntry\s*>/gi)];
  if (!entries.length) return empty("Aucune entrée Ntry reconnue dans le fichier CAMT.053.", "ISO 20022 CAMT.053");
  if (entries.length > 2000) return empty("Le fichier dépasse la limite de 2 000 lignes.", "ISO 20022 CAMT.053");
  const errors: string[] = [], rows: ImportedStatementRow[] = [];
  entries.forEach((item, index) => {
    const block = item[1];
    const amountTag = block.match(/<(?:[\w.-]+:)?Amt\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?Amt\s*>/i);
    const raw = amountTag ? decodeXml(amountTag[2].replace(/<[^>]+>/g, "")) : "";
    const rowCurrency = amountTag?.[1].match(/\bCcy\s*=\s*["']([A-Z]{3})["']/i)?.[1];
    const direction = xmlTag(block, "CdtDbtInd").toUpperCase();
    const dateBlock = xmlBlock(block, "BookgDt") || xmlBlock(block, "ValDt");
    const dateRaw = xmlTag(dateBlock, "Dt") || xmlTag(dateBlock, "DtTm");
    const date = validDate(dateRaw.slice(0, 10)), amount = raw ? magnitude(raw, currency) : null;
    const reference = xmlTag(block, "NtryRef") || xmlTag(block, "AcctSvcrRef") || xmlTag(block, "EndToEndId");
    const description = xmlTag(block, "AddtlNtryInf") || xmlTag(xmlBlock(block, "RmtInf"), "Ustrd") || xmlTag(xmlBlock(block, "RltdPties"), "Nm") || reference || "Opération bancaire";
    if (!date || !amount || (direction !== "CRDT" && direction !== "DBIT") || !description.trim()) {
      errors.push("Entrée CAMT.053 " + (index + 1) + " : date, montant, sens ou libellé invalide."); return;
    }
    if (rowCurrency && rowCurrency !== currency) { errors.push("Entrée CAMT.053 " + (index + 1) + " : devise " + rowCurrency + " différente de celle du compte (" + currency + ")."); return; }
    rows.push({ transaction_date: date, description: description.slice(0, 500),
      external_reference: reference ? reference.slice(0, 160) : null, direction: direction === "CRDT" ? "in" : "out",
      amount_minor: amount, currency,
      source_line_key: ("camt053-" + (reference || (index + 1) + "-" + date + "-" + amount)).slice(0, 160) });
  });
  checkDuplicates(rows, errors);
  return { rows: errors.length ? [] : rows, errors, delimiter: "", detectedProfile: "Relevé ISO 20022 CAMT.053" };
}
export function parseBankStatementFile(source: string, filename: string, currency: string): BankStatementCsvParseResult {
  const text = source.replace(/^\uFEFF/, "");
  if (text.length > 2_000_000) return empty("Fichier trop volumineux (maximum 2 Mo).", "Format non identifié");
  if (!text.trim()) return empty("Le fichier " + filename + " est vide.", "Format non identifié");
  if (/<OFX\b|<STMTTRN\b/i.test(text)) return parseOfx(text, currency);
  if (/<(?:[\w.-]+:)?Ntry\b/i.test(text) || /<\?xml\b|<(?:[\w.-]+:)?Document\b|camt\.053|BkToCstmrStmt/i.test(text)) return parseCamt053(text, currency);
  if (/^:20:|^:25:|^:60[FM]:|^:61:/m.test(text)) return parseMt940(text, currency);
  return parseBankStatementCsv(text, currency);
}
