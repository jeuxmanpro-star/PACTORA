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
};

function detectDelimiter(input: string): string {
  const candidates = [",", ";", "\t"];
  let quoted = false;
  const counts = new Map(candidates.map(candidate => [candidate, 0]));
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '"' && quoted && input[index + 1] === '"') { index++; continue; }
    if (char === '"') { quoted = !quoted; continue; }
    if (!quoted && (char === "\n" || char === "\r")) break;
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

  const finishCell = () => {
    row.push(cell.trim());
    cell = "";
    closedQuote = false;
    atCellStart = true;
  };
  const finishRow = () => {
    finishCell();
    if (row.some(value => value !== "")) records.push(row);
    row = [];
  };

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
      finishRow();
      continue;
    }
    if (closedQuote && (char === " " || char === "\t")) continue;
    cell += char;
    if (char !== " " && char !== "\t") atCellStart = false;
  }
  if (quoted) return { records: [], error: "Le fichier contient un guillemet non fermé." };
  if (cell.length || row.length) finishRow();
  return { records };
}

function minor(value: string, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return "";
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > digits) return "";
  const amount = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
  return amount > BigInt(Number.MAX_SAFE_INTEGER) ? "" : amount.toString();
}

export function parseBankStatementCsv(source: string, currency: string): BankStatementCsvParseResult {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = detectDelimiter(text);
  const parsed = parseRecords(text, delimiter);
  if (parsed.error) return { rows: [], errors: [parsed.error], delimiter };
  const records = parsed.records;
  if (records.length < 2) return { rows: [], errors: ["Le CSV doit contenir un en-tête et au moins une ligne."], delimiter };
  if (records.length - 1 > 2000) return { rows: [], errors: ["Le fichier dépasse la limite de 2 000 lignes."], delimiter };

  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const headers = records[0].map(normalize);
  const find = (names: string[]) => headers.findIndex(header => names.includes(header));
  const dateIndex = find(["date", "transactiondate", "datedevaleur", "dateoperation"]);
  const descriptionIndex = find(["description", "libelle", "label", "details", "motif"]);
  const amountIndex = find(["amount", "montant", "value"]);
  const directionIndex = find(["direction", "sens", "type"]);
  const debitIndex = find(["debit", "debitamount", "montantdebit", "sortie"]);
  const creditIndex = find(["credit", "creditamount", "montantcredit", "entree"]);
  const referenceIndex = find(["reference", "ref", "externalreference", "referenceexterne", "id"]);
  const signedAmountColumns = amountIndex >= 0 && directionIndex >= 0;
  const splitAmountColumns = debitIndex >= 0 && creditIndex >= 0;
  if (dateIndex < 0 || descriptionIndex < 0 || (!signedAmountColumns && !splitAmountColumns)) {
    return { rows: [], errors: ["Colonnes requises : date, libellé et montant/sens, ou deux colonnes débit/crédit."], delimiter };
  }

  const rows: ImportedStatementRow[] = [];
  const errors: string[] = [];
  records.slice(1).forEach((values, index) => {
    const line = index + 2;
    const dateRaw = values[dateIndex] ?? "";
    const description = values[descriptionIndex] ?? "";
    let date = "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) date = dateRaw;
    else {
      const match = dateRaw.match(/^(\d{2})[\/.](\d{2})[\/.](\d{4})$/);
      if (match) date = `${match[3]}-${match[2]}-${match[1]}`;
    }

    let direction: "in" | "out" | null = null;
    let amount = "";
    if (signedAmountColumns) {
      const directionRaw = normalize(values[directionIndex] ?? "");
      direction = ["in", "credit", "entree", "entrant", "recu"].includes(directionRaw) ? "in"
        : ["out", "debit", "sortie", "sortant", "emis", "paye"].includes(directionRaw) ? "out" : null;
      amount = minor((values[amountIndex] ?? "").replace(/\s/g, ""), currency);
    } else {
      const debit = minor((values[debitIndex] ?? "").replace(/\s/g, ""), currency);
      const credit = minor((values[creditIndex] ?? "").replace(/\s/g, ""), currency);
      const hasDebit = !!debit && debit !== "0";
      const hasCredit = !!credit && credit !== "0";
      if (hasDebit !== hasCredit) { direction = hasCredit ? "in" : "out"; amount = hasCredit ? credit : debit; }
    }

    const reference = (values[referenceIndex] ?? "").trim() || null;
    const rowErrors: string[] = [];
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))
      || new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date) rowErrors.push("date invalide");
    if (!description.trim() || description.length > 500) rowErrors.push("libellé manquant ou trop long");
    if (!direction) rowErrors.push("sens invalide ou débit et crédit renseignés simultanément");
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
  return { rows, errors, delimiter };
}
