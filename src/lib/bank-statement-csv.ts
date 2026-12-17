export type CsvDelimiter = "," | ";" | "\t";

export type BankStatementCsvPreview = {
  delimiter: CsvDelimiter;
  headers: string[];
  rows: string[][];
};

export type BankStatementCsvLimits = {
  maxBytes?: number;
  maxRows?: number;
  maxColumns?: number;
};

const DEFAULT_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  maxRows: 10_000,
  maxColumns: 40,
} as const;

function detectDelimiter(source: string): CsvDelimiter {
  const candidates: CsvDelimiter[] = [";", ",", "\t"];
  const firstLine = source.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const counts = candidates.map(delimiter => {
    let quoted = false;
    let count = 0;
    for (let index = 0; index < firstLine.length; index += 1) {
      const char = firstLine[index];
      if (char === '"' && firstLine[index + 1] === '"' && quoted) {
        index += 1;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        count += 1;
      }
    }
    return count;
  });
  const best = Math.max(...counts);
  if (best === 0) throw new Error("Séparateur CSV introuvable. Choisissez-le explicitement.");
  const winners = counts.filter(count => count === best).length;
  if (winners !== 1) throw new Error("Séparateur CSV ambigu. Choisissez-le explicitement.");
  return candidates[counts.indexOf(best)];
}

export function parseBankStatementCsv(
  input: string,
  delimiter?: CsvDelimiter,
  limits: BankStatementCsvLimits = {},
): BankStatementCsvPreview {
  const maxBytes = limits.maxBytes ?? DEFAULT_LIMITS.maxBytes;
  const maxRows = limits.maxRows ?? DEFAULT_LIMITS.maxRows;
  const maxColumns = limits.maxColumns ?? DEFAULT_LIMITS.maxColumns;
  const source = input.replace(/^\uFEFF/, "");
  if (new TextEncoder().encode(source).byteLength > maxBytes) {
    throw new Error("Le fichier CSV dépasse la taille autorisée.");
  }
  if (!source.trim()) throw new Error("Le fichier CSV est vide.");

  const separator = delimiter ?? detectDelimiter(source);
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let afterQuote = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      } else {
        field += char;
      }
      continue;
    }

    if (afterQuote && char !== separator && char !== "\r" && char !== "\n" && char !== " " && char !== "\t") {
      throw new Error("Caractère inattendu après un champ CSV entre guillemets.");
    }
    if (char === '"' && field.length === 0 && !afterQuote) {
      quoted = true;
    } else if (char === '"') {
      throw new Error("Guillemet inattendu dans un champ CSV non délimité par des guillemets.");
    } else if (char === separator) {
      row.push(field.trim());
      field = "";
      afterQuote = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field.trim());
      field = "";
      afterQuote = false;
      if (row.some(value => value.length > 0)) matrix.push(row);
      row = [];
      if (matrix.length > maxRows + 1) throw new Error("Le fichier CSV contient trop de lignes.");
    } else if (!afterQuote) {
      field += char;
    }
  }

  if (quoted) throw new Error("Champ CSV entre guillemets non terminé.");
  row.push(field.trim());
  if (row.some(value => value.length > 0)) matrix.push(row);
  if (matrix.length < 2) throw new Error("Le fichier doit contenir un en-tête et au moins une ligne.");
  if (matrix.length - 1 > maxRows) throw new Error("Le fichier CSV contient trop de lignes.");

  const headers = matrix[0].map(header => header.trim());
  if (headers.length > maxColumns) throw new Error("Le fichier CSV contient trop de colonnes.");
  if (headers.some(header => !header)) throw new Error("Chaque colonne doit avoir un en-tête.");
  const normalized = headers.map(header => header.normalize("NFKC").toLocaleLowerCase("fr-FR"));
  if (new Set(normalized).size !== normalized.length) throw new Error("Le fichier contient des en-têtes en double.");

  const rows = matrix.slice(1).map((values, index) => {
    if (values.length !== headers.length) {
      throw new Error("Nombre de colonnes invalide à la ligne " + (index + 2) + ".");
    }
    return values;
  });

  return { delimiter: separator, headers, rows };
}
