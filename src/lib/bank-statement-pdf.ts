import { currencyFractionDigits } from "./money";
import type { BankStatementCsvParseResult, ImportedStatementRow } from "./bank-statement-csv";

type AmountToken = { raw: string; start: number; end: number; minor: string; negative: boolean; explicitSign: boolean };

function parseAmount(rawValue: string, currency: string, allowZero = false): { minor: string; negative: boolean; explicitSign: boolean } | null {
  let raw = rawValue.trim().replace(/(?:XOF|FCFA|CFA|EUR|USD)$/i, "").trim();
  const explicitSign = /^[+-]/.test(raw) || /^\(/.test(raw) || /-$/.test(raw);
  let negative = false;
  if (/^\(.*\)$/.test(raw)) { negative = true; raw = raw.slice(1, -1).trim(); }
  if (raw.startsWith("-")) { negative = true; raw = raw.slice(1).trim(); }
  else if (raw.startsWith("+")) raw = raw.slice(1).trim();
  if (raw.endsWith("-")) { negative = true; raw = raw.slice(0, -1).trim(); }
  raw = raw.replace(/[ \u00a0\u202f']/g, "");
  if (!raw || /[^0-9.,]/.test(raw) || !/[0-9]/.test(raw)) return null;

  const digits = currencyFractionDigits(currency);
  const comma = raw.lastIndexOf(",");
  const dot = raw.lastIndexOf(".");
  let decimal = "";
  if (comma >= 0 && dot >= 0) {
    decimal = comma > dot ? "," : ".";
  } else if (comma >= 0 || dot >= 0) {
    const separator = comma >= 0 ? "," : ".";
    const suffix = raw.length - (comma >= 0 ? comma : dot) - 1;
    const fraction = raw.slice((comma >= 0 ? comma : dot) + 1);
    if ((digits > 0 && suffix > 0 && suffix <= digits) || (digits === 0 && suffix > 0 && /^0+$/.test(fraction))) decimal = separator;
  }
  let whole = raw;
  let fraction = "";
  if (decimal) {
    const index = raw.lastIndexOf(decimal);
    whole = raw.slice(0, index).replace(/[.,]/g, "");
    fraction = raw.slice(index + 1);
  } else {
    whole = raw.replace(/[.,]/g, "");
  }
  if (!/^\d+$/.test(whole) || (fraction && !/^\d+$/.test(fraction)) || fraction.length > digits && !(digits === 0 && /^0+$/.test(fraction))) return null;
  const factor = 10n ** BigInt(digits);
  const padded = (fraction + "0".repeat(digits)).slice(0, digits) || "0";
  const minor = BigInt(whole) * factor + BigInt(padded);
  if (minor > 9_000_000_000_000_000_000n || (!allowZero && minor === 0n)) return null;
  return { minor: minor.toString(), negative, explicitSign };
}

function validDate(year: number, month: number, day: number): string | null {
  const value = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

function extractDate(line: string): { date: string; rest: string } | null {
  const match = line.match(/^\s*(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b|^\s*(\d{1,2})[/. -](\d{1,2})[/. -](\d{2}|\d{4})\b/);
  if (!match) return null;
  let date: string | null;
  const length = match[0].length;
  if (match[1]) date = validDate(Number(match[1]), Number(match[2]), Number(match[3]));
  else {
    const rawYear = Number(match[6]);
    const year = match[6].length === 2 ? (rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear) : rawYear;
    date = validDate(year, Number(match[5]), Number(match[4]));
  }
  if (!date) return { date: "", rest: line.slice(length).trim() };
  return { date, rest: line.slice(length).replace(/^\s*(?:\d{1,2}:\d{2}(?::\d{2})?)?\s*/, "").trim() };
}

const amountPattern = /(?<![\p{L}\d])(?:[+-]\s*)?(?:\(\s*)?(?:\d{1,3}(?:[ \u00a0\u202f.'’]\d{3})+|\d+)(?:[,.]\d{1,3})?(?:\s*\))?-?(?![\p{L}\d])/gu;

function amountTokens(value: string, currency: string): AmountToken[] {
  const result: AmountToken[] = [];
  for (const match of value.matchAll(amountPattern)) {
    const raw = match[0].trim();
    const parsed = parseAmount(raw, currency, true);
    if (parsed) result.push({ raw, start: match.index ?? 0, end: (match.index ?? 0) + match[0].length, ...parsed });
  }
  return result;
}

function directionFromDescription(value: string): "in" | "out" | null {
  const text = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const debit = /\b(debit|sortie|retrait|prelevement|paiement|frais|commission|withdrawal|sent|emis)\b/.test(text);
  const credit = /\b(credit|entree|versement|encaissement|deposit|received|recu|remise)\b/.test(text);
  if (debit === credit) return null;
  return debit ? "out" : "in";
}

function cleanDescription(value: string, tokens: AmountToken[]): string {
  let result = value;
  for (const token of [...tokens].sort((a, b) => b.start - a.start)) result = result.slice(0, token.start) + " " + result.slice(token.end);
  return result.replace(/\b(?:CR|DR|DB|CREDIT|DEBIT)\b/gi, " ").replace(/\s+/g, " ").replace(/[|;,:-]\s*$/, "").trim();
}

/**
 * Conservative parser for bank-statement text extracted from digital PDFs or OCR.
 * It only accepts date-led rows and refuses amount columns it cannot distinguish
 * safely; it never guesses a debit/credit direction from an unsigned amount alone.
 */
export function parseBankStatementPdfText(source: string, currency: string): BankStatementCsvParseResult {
  const lines = source.replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/\u00a0/g, " ").replace(/\u202f/g, " ").trim()).filter(Boolean);
  if (!lines.length) return { rows: [], errors: ["Aucun texte exploitable n’a été extrait du PDF."], delimiter: "", detectedProfile: "PDF bancaire" };
  if (lines.length > 12_000) return { rows: [], errors: ["Le PDF contient trop de lignes de texte pour être analysé en une seule fois."], delimiter: "", detectedProfile: "PDF bancaire" };
  const header = lines.slice(0, 30).join(" ");
  const hasDebitCreditColumns = /\bdebit\b|\bdébit\b/i.test(header) && /\bcredit\b|\bcrédit\b/i.test(header);
  const rows: ImportedStatementRow[] = [];
  const errors: string[] = [];
  let candidateCount = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const dated = extractDate(line);
    if (!dated) continue;
    candidateCount++;
    if (!dated.date) { errors.push("Ligne PDF " + (index + 1) + " : date invalide."); continue; }
    const tokens = amountTokens(dated.rest, currency);
    if (!tokens.length) { errors.push("Ligne PDF " + (index + 1) + " : aucun montant exploitable."); continue; }

    let direction: "in" | "out" | null = null;
    let selected: AmountToken | null = null;
    if (tokens.length === 1) {
      selected = tokens[0];
      if (selected.explicitSign) direction = selected.negative ? "out" : "in";
      else if (!hasDebitCreditColumns) direction = directionFromDescription(dated.rest);
    } else if (hasDebitCreditColumns && (tokens.length === 2 || tokens.length === 3)) {
      const debit = parseAmount(tokens[0].raw, currency, true);
      const credit = parseAmount(tokens[1].raw, currency, true);
      if (debit && credit && ((debit.minor === "0") !== (credit.minor === "0"))) {
        direction = debit.minor !== "0" ? "out" : "in";
        selected = debit.minor !== "0" ? tokens[0] : tokens[1];
      }
    }

    if (!selected || !direction) {
      errors.push("Ligne PDF " + (index + 1) + " : colonnes débit/crédit ou sens du montant ambigus ; vérifiez le relevé ou utilisez le format CSV/OFX/MT940/CAMT.053.");
      continue;
    }
    const description = cleanDescription(dated.rest, tokens);
    if (description.length < 2 || description.length > 500) {
      errors.push("Ligne PDF " + (index + 1) + " : libellé absent ou trop long.");
      continue;
    }
    rows.push({
      transaction_date: dated.date,
      description,
      external_reference: null,
      direction,
      amount_minor: selected.minor,
      currency,
      source_line_key: ("pdf-line-" + (index + 1) + "-" + dated.date + "-" + direction + "-" + selected.minor).slice(0, 160),
    });
  }

  if (!candidateCount) errors.push("Aucune ligne de transaction datée n’a été reconnue. Le relevé peut être scanné ou présenter une mise en page non prise en charge.");
  if (rows.length > 2000) errors.push("Le fichier dépasse la limite de 2 000 lignes.");
  if (errors.length) return { rows: [], errors: errors.slice(0, 40), delimiter: "", detectedProfile: "Relevé bancaire PDF (analyse prudente)" };
  return { rows, errors: [], delimiter: "", detectedProfile: "Relevé bancaire PDF (analyse prudente)" };
}
