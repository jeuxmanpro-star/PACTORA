export interface PdfTextItemLike {
  str?: string;
  transform?: readonly number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

/**
 * Rebuilds readable lines from PDF.js text items while preserving their source order.
 * PDF.js emits positioned fragments rather than paragraphs, so baseline changes and
 * horizontal gaps are used only as conservative whitespace hints.
 */
export function extractPdfText(items: readonly PdfTextItemLike[]): string {
  let output = "";
  let previousBaseline: number | null = null;
  let previousRight: number | null = null;
  let previousHeight = 10;

  for (const item of items) {
    const value = item.str?.replace(/[\t\r]+/g, " ") ?? "";
    if (!value) continue;

    const x = item.transform?.[4];
    const baseline = item.transform?.[5];
    const height = Math.abs(item.transform?.[3] ?? item.height ?? 10) || 10;

    if (baseline !== undefined && Number.isFinite(baseline) && previousBaseline !== null) {
      if (Math.abs(baseline - previousBaseline) > Math.max(2, Math.min(previousHeight, height) * 0.45)) {
        if (output && !output.endsWith("\n")) output += "\n";
        previousRight = null;
      }
    }

    if (typeof x === "number" && Number.isFinite(x) && previousRight !== null) {
      const gap = x - previousRight;
      if (gap > Math.max(1.25, previousHeight * 0.12) && output && !/[\s]$/.test(output) && !/^\s/.test(value)) {
        output += " ";
      }
    }

    output += value;
    if (item.hasEOL && !output.endsWith("\n")) output += "\n";

    if (baseline !== undefined && Number.isFinite(baseline)) previousBaseline = baseline;
    if (typeof x === "number" && Number.isFinite(x) && typeof item.width === "number" && Number.isFinite(item.width)) {
      previousRight = x + item.width;
    } else {
      previousRight = null;
    }
    previousHeight = height;
  }

  return output
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Short headers, page numbers and isolated labels are not enough to skip OCR. */
export function shouldUsePdfText(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  const meaningfulCharacters = text.replace(/\s/g, "").length;
  const words = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return meaningfulCharacters >= 32 && words.length >= 5;
}
