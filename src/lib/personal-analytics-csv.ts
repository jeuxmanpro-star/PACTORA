export const PERSONAL_ANALYTICS_EXPORT_LIMIT = 5000;

export function escapePersonalAnalyticsCsvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  // Prevent spreadsheet formula execution, including values with leading whitespace/control characters.
  if (/^[\\s\\u0000-\\u001f]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function buildPersonalAnalyticsCsv(rows: readonly (readonly unknown[])[]): string {
  return "\\uFEFF" + rows
    .map((row) => row.map(escapePersonalAnalyticsCsvCell).join(";"))
    .join("\\r\\n") + "\\r\\n";
}

export function isPersonalAnalyticsExportTruncated(rowCount: number): boolean {
  return rowCount > PERSONAL_ANALYTICS_EXPORT_LIMIT;
}
