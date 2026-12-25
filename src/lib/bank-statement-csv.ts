import { currencyFractionDigits } from "./money";

export type ImportedStatementRow = {
  transaction_date: string;
  description: string;
  external_reference: string | null;
  direction: "in" | "out";
  amount_minor: string;
  currency: string;
  source_line_key: string;
};

export type BankStatementCsvParseResult = {
  rows: ImportedStatementRow[];
  errors: string[];
  delimiter: string;
  detectedProfile: string;
};

function detectDelimiter(input: string): string {
  const candidates = [",", ";", "\t"];
  let quoted = false;
  let lineBreaks = 0;
  const counts = new Map(candidates.map(candidate => [candidate, 0]));
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '"' && quoted && input[index + 1] === '"') { index++; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (!quoted && (char === "\n" || char === "\r")) { lineBreaks++; if (char === "\r" && input[index + 1] === "\n") index++; if (lineBreaks >= 10) break; continue; }
    if (!quoted && counts.has(char)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  return candidates.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0] ?? ",";
}

function parseRecords(source: string, delimiter: string): { records: string[][]; error?: string } {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  let atCellStart = true;
  const finishCell = () => { row.push(cell.trim()); cell = ""; closedQuote = false; atCellStart = true; };
  const finishRow = () => { finishCell(); if (row.some(value => value !== "")) records.push(row); row = []; };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
      continue;
    }
    if (closedQuote && char !== delimiter && char !== "\n" && char !== "\r" && char !== " " && char !== "\t") {
      return { records: [], error: "Caractère inattendu après un champ entre guillemets." };
    }
    if (char === '"' && atCellStart) { quoted = true; atCellStart = false; continue; }
    if (char === delimiter) { finishCell(); continue; }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      finishRow(); continue;
    }
    if (closedQuote && (char === " " || char === "\t")) continue;
    cell += char;
    if (char !== " " && char !== "\t") atCellStart = false;
  }
  if (quoted) return { records: [], error: "Le fichier contient un guillemet non fermé." };
  if (cell.length || row.length) finishRow();
  return { records };
}

type ParsedAmount = { amount: string; sign: 1 | -1 } | null;
function parseAmountToken(value: string, currency: string): ParsedAmount {
  let raw = value.trim().replace(/[\u00a0\u202f\s']/g, "");
  if (!raw) return null;
  let sign: 1 | -1 = 1;
  if (/^\(.*\)$/.test(raw)) { sign = -1; raw = raw.slice(1, -1); }
  if (raw.startsWith("-")) { sign = -1; raw = raw.slice(1); }
  else if (raw.endsWith("-")) { sign = -1; raw = raw.slice(0, -1); }
  else if (raw.startsWith("+")) raw = raw.slice(1);
  raw = raw.replace(/(?:XOF|FCFA|CFA|EUR|USD)$/i, "").replace(/^(?:XOF|FCFA|CFA|EUR|USD)/i, "");
  if (!raw || !/[0-9]/.test(raw) || /[^0-9.,]/.test(raw)) return null;
  const digits = currencyFractionDigits(currency);
  const separatorCount = (raw.match(/[.,]/g) ?? []).length;
  const lastSeparator = Math.max(raw.lastIndexOf(","), raw.lastIndexOf("."));
  const trailingDigits = lastSeparator < 0 ? 0 : raw.length - lastSeparator - 1;
  if (digits === 0 && separatorCount === 1 && trailingDigits !== 3) return null;
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  let decimalSeparator = "";
  if (lastComma >= 0 && lastDot >= 0) decimalSeparator = lastComma > lastDot ? "," : ".";
  else if (lastComma >= 0 || lastDot >= 0) {
    const separator = lastComma >= 0 ? "," : ".";
    const after = raw.length - (lastComma >= 0 ? lastComma : lastDot) - 1;
    if (digits > 0 && after > 0 && after <= digits) decimalSeparator = separator;
  }
  let whole = raw;
  let fraction = "";
  if (decimalSeparator) {
    const index = raw.lastIndexOf(decimalSeparator);
    whole = raw.slice(0, index).replace(/[.,]/g, "");
    fraction = raw.slice(index + 1);
  } else whole = raw.replace(/[.,]/g, "");
  if (!/^\d+$/.test(whole) || (fraction && !/^\d+$/.test(fraction)) || fraction.length > digits) return null;
  const factor = 10n ** BigInt(digits);
  const minor = BigInt(whole) * factor + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  if (minor <= 0n || minor > 9_000_000_000_000_000_000n) return null;
  return { amount: minor.toString(), sign };
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function directionFromLabel(value: string): "in" | "out" | null {
  const token = normalize(value);
  if (["in","credit","entree","entrant","recu","reception","cashin","deposit","received","paymentreceived"].includes(token)) return "in";
  if (["out","debit","sortie","sortant","emis","paye","envoi","cashout","withdrawal","payment","sent"].includes(token)) return "out";
  return null;
}

export function parseBankStatementCsv(source: string, currency: string): BankStatementCsvParseResult {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = detectDelimiter(text);
  const parsed = parseRecords(text, delimiter);
  const empty = (errors: string[], detectedProfile = "Format non identifié") => ({ rows: [] as ImportedStatementRow[], errors, delimiter, detectedProfile });
  if (parsed.error) return empty([parsed.error]);
  const records = parsed.records;
  if (records.length < 2) return empty(["Le CSV doit contenir un en-tête et au moins une ligne."]);
  const normalizeHeader = (value: string) => normalize(value);
  const headerInfo = (row: string[]) => {
    const headers = row.map(normalizeHeader);
    const find = (names: string[]) => headers.findIndex(header => names.includes(header));
    const dateIndex = find(["date","transactiondate","valuedate","bookingdate","bookeddate","postingdate","posteddate","operationdate","accountingdate","datedevaleur","dateoperation","datecomptable","datetime","transactiondatetime","completiontime"]);
    const descriptionIndex = find(["description","libelle","label","details","motif","narrative"]);
    const amountIndex = find(["amount","montant","value","amountxof","montantfcfa","montantxof"]);
    const directionIndex = find(["direction","sens","type","transactiontype"]);
    const debitIndex = find(["debit","debitamount","montantdebit","sortie","withdrawal"]);
    const creditIndex = find(["credit","creditamount","montantcredit","entree","deposit"]);
    const referenceIndex = find(["reference","ref","externalreference","referenceexterne","id","transactionid","receiptno"]);
    const currencyIndex = find(["currency","devise","monnaie"]);
    const signedAmountColumns = amountIndex >= 0;
    const splitAmountColumns = debitIndex >= 0 && creditIndex >= 0;
    return { headers, dateIndex, descriptionIndex, amountIndex, directionIndex, debitIndex, creditIndex, referenceIndex, currencyIndex,
      valid: dateIndex >= 0 && descriptionIndex >= 0 && (signedAmountColumns || splitAmountColumns) };
  };
  let headerIndex = -1;
  let header: ReturnType<typeof headerInfo> | null = null;
  for (let index = 0; index < Math.min(records.length - 1, 10); index++) {
    const candidate = headerInfo(records[index]);
    if (candidate.valid) { headerIndex = index; header = candidate; break; }
  }
  if (!header || headerIndex < 0) return empty(["En-tête introuvable dans les 10 premières lignes. Colonnes attendues : date, libellé et montant/sens, ou débit/crédit."]);
  const dataRows = records.slice(headerIndex + 1);
  if (dataRows.length > 2000) return empty(["Le fichier dépasse la limite de 2 000 lignes."]);
  const headerText = header.headers.join(" ");
  const sampleText = records.slice(headerIndex, headerIndex + 4).flat().join(" ").toLowerCase();
  const detectedProfile = headerText.includes("transactionid") ? "MTN MoMo (profil de colonnes détecté)"
    : headerText.includes("montantfcfa") || headerText.includes("amountxof") ? "Wave / export Mobile Money FCFA (profil de colonnes détecté)"
    : /reception|envoi/.test(sampleText) ? "Mobile Money (type réception/envoi détecté)"
    : /moov/.test(sampleText) ? "Moov Money (libellé détecté)"
    : header.debitIndex >= 0 && header.creditIndex >= 0 ? "Relevé à colonnes débit/crédit"
    : "CSV bancaire générique";
  const rows: ImportedStatementRow[] = [];
  const errors: string[] = [];
  dataRows.forEach((values, index) => {
    const line = headerIndex + index + 2;
    const dateRaw = (values[header!.dateIndex] ?? "").trim();
    const description = values[header!.descriptionIndex] ?? "";
    let date = "";
    if (/^\d{4}-\d{2}-\d{2}(?:[ T].*)?$/.test(dateRaw)) date = dateRaw.slice(0,10);
    else {
      const match = dateRaw.match(/^(\d{2})[\/.](\d{2})[\/.](\d{4})$/);
      if (match) date = `${match[3]}-${match[2]}-${match[1]}`;
    }
    let direction: "in" | "out" | null = null;
    let amount = "";
    let sign: 1 | -1 = 1;
    if (header!.amountIndex >= 0) {
      const parsedAmount = parseAmountToken(values[header!.amountIndex] ?? "", currency);
      amount = parsedAmount?.amount ?? "";
      sign = parsedAmount?.sign ?? 1;
      direction = header!.directionIndex >= 0 ? directionFromLabel(values[header!.directionIndex] ?? "") : null;
      if (direction && parsedAmount && ((direction === "in" && sign < 0) || (direction === "out" && sign > 0 && /^\s*-/.test(values[header!.amountIndex] ?? "")))) {
        direction = null;
      } else if (!direction && parsedAmount && sign < 0) direction = "out";
    } else {
      const debit = parseAmountToken(values[header!.debitIndex] ?? "", currency);
      const credit = parseAmountToken(values[header!.creditIndex] ?? "", currency);
      const hasDebit = !!debit;
      const hasCredit = !!credit;
      if (hasDebit !== hasCredit) { direction = hasCredit ? "in" : "out"; amount = (hasCredit ? credit : debit)!.amount; }
    }
    const reference = (values[header!.referenceIndex] ?? "").trim() || null;
    const currencyRaw = (values[header!.currencyIndex] ?? "").trim();
    const currencyToken = normalize(currencyRaw);
    const normalizedCurrency = ["fcfa","cfa","francsfa","francafricain"].includes(currencyToken) ? "XOF" : currencyToken.toUpperCase();
    const rowErrors: string[] = [];
    if (currencyRaw && normalizedCurrency !== currency) rowErrors.push(`devise du fichier (${currencyRaw}) différente de celle du compte (${currency})`);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))
      || new Date(date + "T00:00:00Z").toISOString().slice(0,10) !== date) rowErrors.push("date invalide");
    if (!description.trim() || description.length > 500) rowErrors.push("libellé manquant ou trop long");
    if (!direction) rowErrors.push("sens absent, inconnu ou contradictoire avec le signe du montant");
    if (!amount || amount === "0") rowErrors.push("montant invalide ou précision excessive");
    if (reference && reference.length > 160) rowErrors.push("référence trop longue");
    if (rowErrors.length) errors.push(`Ligne ${line} : ${rowErrors.join(", ")}.`);
    else rows.push({
      transaction_date: date, description: description.trim(), external_reference: reference,
      direction: direction as "in" | "out", amount_minor: amount, currency,
      source_line_key: `csv-row-${line}-${date}-${direction}-${amount}`,
    });
  });
  const seen = new Set<string>();
  rows.forEach(item => {
    if (item.external_reference) {
      const key = item.external_reference.toLowerCase();
      if (seen.has(key)) errors.push(`Référence répétée dans le fichier : ${item.external_reference}.`);
      seen.add(key);
    }
  });
  return { rows, errors, delimiter, detectedProfile };
}
