import { currencyFractionDigits } from "@/lib/money";

export type ReceiptField<T> = {
  value: T;
  confidence: number;
  evidence: string;
};

export type ReceiptItemCandidate = ReceiptField<{ description: string; amountMinor: number }>;

export type ReceiptExtraction = {
  items: ReceiptItemCandidate[];
  merchant: ReceiptField<string> | null;
  date: ReceiptField<string> | null;
  receiptNumber: ReceiptField<string> | null;
  currency: ReceiptField<string>;
  subtotalMinor: ReceiptField<number> | null;
  taxMinor: ReceiptField<number> | null;
  totalMinor: ReceiptField<number> | null;
  rawText: string;
  ocrConfidence: number | null;
};

const CURRENCY_PATTERNS: Array<{ pattern: RegExp; currency: string; confidence: number }> = [
  { pattern: /\bXOF\b|\bFCFA\b|\bF\s*CFA\b/i, currency: "XOF", confidence: 0.96 },
  { pattern: /\bXAF\b/i, currency: "XAF", confidence: 0.96 },
  { pattern: /\bEUR\b|€/i, currency: "EUR", confidence: 0.96 },
  { pattern: /\bUSD\b|\$/i, currency: "USD", confidence: 0.94 },
  { pattern: /\bGBP\b|£/i, currency: "GBP", confidence: 0.94 },
];

const TOTAL_LABEL = /^(?!.*\b(?:sous[ -]?total|subtotal|total\s*ht|montant\s*ht|net\s*ht)\b).*\b(total\s*(?:ttc|g[ée]n[ée]ral|d[ûu]|pay[ée])?|net\s*[àa]\s*payer|montant\s*(?:ttc|total)|amount\s*due|grand\s*total|balance\s*due|a\s*payer)\b/i;
const SUBTOTAL_LABEL = /\b(sous[ -]?total|subtotal|montant\s*ht|total\s*ht|net\s*ht)\b/i;
const TAX_LABEL = /\b(tva|vat|taxe?s?|tax)\b/i;
const NON_AMOUNT_LINE = /\b(t[ée]l[ée]phone|t[ée]l\.?|mobile|nif|ifu|siret|www\.|https?:|email|fax)\b/i;
const IDENTIFIER_LINE = /\b(?:facture|invoice|re[çc]u|receipt|ticket)\s*(?:n[°ºo]|no\.?|num[ée]ro|#|:)\s*[a-z0-9][a-z0-9/-]{3,}\b|\b(?:n[°ºo]|no\.?|num[ée]ro|r[ée]f[ée]rence|ref\.?)\s*[:#-]?\s*[a-z0-9][a-z0-9/-]{3,}\b/i;
const HEADER_LINE = /\b(re[çc]u|facture|ticket|duplicata|original|merci|bienvenue|receipt|invoice|caisse)\b/i;

function normalizeLine(value: string): string {
  return value.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
}

function parseDate(value: string): string | null {
  const line = normalizeLine(value);
  const iso = line.match(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/);
  const local = line.match(/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2}|\d{2})\b/);
  let year: number, month: number, day: number;
  if (iso) {
    year = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
  } else if (local) {
    day = Number(local[1]); month = Number(local[2]); year = Number(local[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
  } else return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

function moneyTokens(line: string): string[] {
  const matches = line.match(/(?:\d{1,3}(?:[ .,'’]\d{3})+|\d+)(?:[,.]\d{1,2})?/g);
  return matches ?? [];
}

function parseMoneyToken(token: string, currency: string): number | null {
  const value = token.replace(/[\s'’]/g, "");
  if (!/^[\d.,]+$/.test(value)) return null;
  const comma = value.lastIndexOf(",");
  const dot = value.lastIndexOf(".");
  let decimalSeparator: "," | "." | null = null;
  if (comma >= 0 && dot >= 0) {
    const last = Math.max(comma, dot);
    const trailing = value.length - last - 1;
    if (trailing > 0 && trailing <= 2) decimalSeparator = value[last] as "," | ".";
  } else if (comma >= 0 || dot >= 0) {
    const separator = comma >= 0 ? "," : ".";
    const index = value.lastIndexOf(separator);
    const trailing = value.length - index - 1;
    if (trailing > 0 && trailing <= 2) decimalSeparator = separator;
  }
  if (decimalSeparator) {
    const index = value.lastIndexOf(decimalSeparator);
    const whole = value.slice(0, index).replace(/[.,]/g, "") || "0";
    const fraction = value.slice(index + 1).replace(/[.,]/g, "");
    const digits = currencyFractionDigits(currency);
    const base = BigInt(whole) * (10n ** BigInt(digits));
    if (digits === 0) {
      const rounded = fraction.length && Number(fraction[0]) >= 5 ? 1n : 0n;
      const amount = BigInt(whole) + rounded;
      return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
    }
    const kept = (fraction + "0".repeat(digits)).slice(0, digits);
    const amount = base + BigInt(kept || "0");
    return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
  }
  const whole = value.replace(/[.,]/g, "");
  if (!/^\d+$/.test(whole)) return null;
  const amount = BigInt(whole) * (10n ** BigInt(currencyFractionDigits(currency)));
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

function amountFromLine(line: string, currency: string): number | null {
  if (NON_AMOUNT_LINE.test(line) || IDENTIFIER_LINE.test(line) || parseDate(line)) return null;
  const tokens = moneyTokens(line);
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const amount = parseMoneyToken(tokens[index], currency);
    if (amount !== null && amount > 0) return amount;
  }
  return null;
}

function confidenceForLine(base: number, index: number, lineConfidences?: Array<number | null>): number {
  const observed = lineConfidences?.[index];
  if (typeof observed !== "number" || !Number.isFinite(observed)) return base;
  return Math.min(base, Math.max(0, Math.min(100, observed)) / 100);
}

function bestAmount(
  lines: string[],
  currency: string,
  pattern: RegExp,
  confidence: number,
  lineConfidences?: Array<number | null>,
): ReceiptField<number> | null {
  const candidates = lines.flatMap((line, index) => {
    if (!pattern.test(line)) return [];
    const amount = amountFromLine(line, currency);
    return amount === null ? [] : [{
      value: amount,
      confidence: confidenceForLine(confidence, index, lineConfidences),
      evidence: line,
    }];
  });
  return candidates.length ? candidates[candidates.length - 1] : null;
}

export type ReceiptAmountSuggestion = { amountMinor: number; taxRate: string };

/**
 * Only return an amount that is safe to suggest automatically.
 * Guessed fallback amounts, implicit currencies and inconsistent tax arithmetic
 * remain visible to the user but never prefill an accounting line.
 */
export function getReceiptAmountSuggestion(result: ReceiptExtraction, source: "ocr" | "pdf_text" = "ocr"): ReceiptAmountSuggestion | null {
  // Native text has no OCR score. Its candidates still require human confirmation
  // and the same explicit-currency, evidence and arithmetic checks.
  if (source === "ocr" && (result.ocrConfidence === null || result.ocrConfidence < 65)) return null;
  if (result.currency.confidence < 0.8 || !result.totalMinor || result.totalMinor.confidence < 0.85) return null;

  if (result.subtotalMinor) {
    if (result.subtotalMinor.confidence < 0.85) return null;
    if (result.taxMinor) {
      if (result.taxMinor.confidence < 0.8
        || result.subtotalMinor.value + result.taxMinor.value !== result.totalMinor.value) return null;
      const rate = result.subtotalMinor.value > 0
        ? Math.round((result.taxMinor.value / result.subtotalMinor.value) * 100000) / 1000
        : 0;
      return { amountMinor: result.subtotalMinor.value, taxRate: String(rate) };
    }
    if (result.subtotalMinor.value !== result.totalMinor.value) return null;
    return { amountMinor: result.subtotalMinor.value, taxRate: "0" };
  }

  return { amountMinor: result.totalMinor.value, taxRate: "0" };
}

export function formatReceiptAmountInput(minor: number, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const value = BigInt(Math.max(0, Math.trunc(minor)));
  if (digits === 0) return value.toString();
  const scale = 10n ** BigInt(digits);
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(digits, "0");
  return whole.toString() + "." + fraction;
}

/**
 * Extracts receipt candidates from OCR lines. Values are suggestions with evidence,
 * never accounting facts: callers must show them for human review before creating a record.
 */
export function extractReceiptData(
  inputLines: string[],
  defaultCurrency = "XOF",
  ocrConfidence: number | null = null,
  lineConfidences?: Array<number | null>,
): ReceiptExtraction {
  const indexedLines = inputLines.map((line, index) => ({ line: normalizeLine(line), index }))
    .filter((item) => Boolean(item.line)).slice(0, 500);
  const lines = indexedLines.map((item) => item.line);
  const confidences = indexedLines.map((item) => lineConfidences?.[item.index] ?? null);
  const rawText = lines.join("\n");
  const currencyIndex = lines.findIndex((line) => CURRENCY_PATTERNS.some((item) => item.pattern.test(line)));
  const currencyMatch = currencyIndex >= 0
    ? CURRENCY_PATTERNS.find((item) => item.pattern.test(lines[currencyIndex]))
    : undefined;
  const currency = currencyMatch
    ? {
      value: currencyMatch.currency,
      confidence: confidenceForLine(currencyMatch.confidence, currencyIndex, confidences),
      evidence: lines[currencyIndex],
    }
    : { value: /^[A-Z]{3}$/.test(defaultCurrency) ? defaultCurrency : "XOF", confidence: 0.35, evidence: "Devise de l’organisation utilisée par défaut ; devise du reçu non détectée." };

  // Item candidates are extracted from the actual OCR line, not from a receipt template.
  // They are deliberately low-confidence and must be explicitly accepted by the user.
  const items: ReceiptItemCandidate[] = lines.flatMap((line, index) => {
    if (TOTAL_LABEL.test(line) || SUBTOTAL_LABEL.test(line) || TAX_LABEL.test(line)
      || NON_AMOUNT_LINE.test(line) || IDENTIFIER_LINE.test(line) || parseDate(line)) return [];
    const match = line.match(/^(.*?)(?:\s+)(\d[\d .,'’]*(?:[,.]\d{1,2})?)\s*(?:FCFA|F\s*CFA|XOF|XAF|EUR|USD|GBP)?$/i);
    if (!match) return [];
    const description = normalizeLine(match[1]).replace(/[·•*-]+$/, "").trim();
    const amount = parseMoneyToken(match[2].trim(), currency.value);
    if (!description || !/[A-Za-zÀ-ÿ]/.test(description) || description.length > 160 || amount === null || amount <= 0) return [];
    return [{ value: { description, amountMinor: amount }, confidence: confidenceForLine(0.58, index, confidences), evidence: line }];
  }).slice(0, 40);

  const merchantIndex = lines.slice(0, 8).findIndex((line) =>
    /[A-Za-zÀ-ÿ]/.test(line) && line.length >= 3 && !HEADER_LINE.test(line)
      && !NON_AMOUNT_LINE.test(line) && !parseDate(line) && !/\d{5,}/.test(line),
  );
  const merchantLine = merchantIndex >= 0 ? lines[merchantIndex] : null;
  const merchant = merchantLine ? {
    value: merchantLine.slice(0, 180),
    confidence: confidenceForLine(0.62, merchantIndex, confidences),
    evidence: merchantLine,
  } : null;

  const dateCandidate = lines.map((line, index) => ({ line, index, value: parseDate(line) }))
    .find((item) => item.value !== null);
  const date = dateCandidate?.value
    ? {
      value: dateCandidate.value,
      confidence: confidenceForLine(0.92, dateCandidate.index, confidences),
      evidence: dateCandidate.line,
    }
    : null;

  const receiptIndex = lines.findIndex((line) => /\b(?:n[°ºo]|no\.?|num[ée]ro|r[ée]f[ée]rence|ref\.?|ticket)\s*[:#-]?\s*[a-z0-9][a-z0-9/-]{3,}\b/i.test(line));
  const receiptLine = receiptIndex >= 0 ? lines[receiptIndex] : null;
  const receiptMatch = receiptLine?.match(/\b(?:n[°ºo]|no\.?|num[ée]ro|r[ée]f[ée]rence|ref\.?|ticket)\s*[:#-]?\s*([a-z0-9][a-z0-9/-]{3,})\b/i);
  const receiptNumber = receiptMatch?.[1]
    ? {
      value: receiptMatch[1].slice(0, 80),
      confidence: confidenceForLine(0.84, receiptIndex, confidences),
      evidence: receiptLine ?? "",
    }
    : null;

  const total = bestAmount(lines, currency.value, TOTAL_LABEL, 0.96, confidences);
  const subtotal = bestAmount(lines, currency.value, SUBTOTAL_LABEL, 0.94, confidences);
  const tax = bestAmount(lines, currency.value, TAX_LABEL, 0.88, confidences);
  let totalMinor = total;
  if (!totalMinor && subtotal && tax) {
    totalMinor = {
      value: subtotal.value + tax.value,
      confidence: Math.min(subtotal.confidence, tax.confidence) * 0.75,
      evidence: subtotal.evidence + " + " + tax.evidence,
    };
  }
  if (!totalMinor) {
    const start = Math.max(0, lines.length - 10);
    const fallback = lines.slice(start).map((line, index) => ({
      line,
      value: amountFromLine(line, currency.value),
      confidence: confidenceForLine(0.38, start + index, confidences),
    }))
      .filter((item): item is { line: string; value: number; confidence: number } => item.value !== null)
      .sort((a, b) => b.value - a.value)[0];
    if (fallback) totalMinor = { value: fallback.value, confidence: fallback.confidence, evidence: fallback.line };
  }

  return { items, merchant, date, receiptNumber, currency, subtotalMinor: subtotal, taxMinor: tax, totalMinor, rawText, ocrConfidence: typeof ocrConfidence === "number" && Number.isFinite(ocrConfidence) ? Math.max(0, Math.min(100, ocrConfidence)) : null };
}
