import { describe, expect, it } from "vitest";
import {
  buildPersonalAnalyticsCsv,
  escapePersonalAnalyticsCsvCell,
  isPersonalAnalyticsExportTruncated,
  PERSONAL_ANALYTICS_EXPORT_LIMIT,
} from "./personal-analytics-csv";

describe("personal analytics CSV serialization", () => {
  it("quotes cells and doubles embedded quotes", () => {
    expect(escapePersonalAnalyticsCsvCell('Attestation "Bac"; session'))
      .toBe('"Attestation ""Bac""; session"');
  });

  it("preserves Unicode and represents nullish values as empty cells", () => {
    expect(escapePersonalAnalyticsCsvCell("Éducation — Ouagadougou")).toBe('"Éducation — Ouagadougou"');
    expect(escapePersonalAnalyticsCsvCell(null)).toBe('""');
    expect(escapePersonalAnalyticsCsvCell(undefined)).toBe('""');
  });

  it.each(["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", "\t=cmd"])(
    "neutralizes spreadsheet formula prefix %s",
    (value) => {
      expect(escapePersonalAnalyticsCsvCell(value)).toBe('"\'' + value + '"');
    },
  );

  it("adds UTF-8 BOM, semicolon separators and Windows-compatible line endings", () => {
    expect(buildPersonalAnalyticsCsv([
      ["Titre", "Catégorie"],
      ["Diplôme", "Éducation"],
    ])).toBe("\uFEFF\"Titre\";\"Catégorie\"\r\n\"Diplôme\";\"Éducation\"\r\n");
  });

  it("applies the documented strict export boundary", () => {
    expect(PERSONAL_ANALYTICS_EXPORT_LIMIT).toBe(5000);
    expect(isPersonalAnalyticsExportTruncated(0)).toBe(false);
    expect(isPersonalAnalyticsExportTruncated(5000)).toBe(false);
    expect(isPersonalAnalyticsExportTruncated(5001)).toBe(true);
  });
});
