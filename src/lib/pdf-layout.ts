export interface PdfLayoutItem {
  str?: string;
  transform?: readonly number[];
  width?: number;
  height?: number;
  fontName?: string;
  hasEOL?: boolean;
}

export interface PdfLayoutFragment {
  text: string;
  x: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

export interface PdfLayoutLine {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  alignment: "left" | "center" | "right";
  fragments: PdfLayoutFragment[];
}

export type PdfLayoutBlock =
  | { kind: "heading" | "paragraph"; line: PdfLayoutLine }
  | { kind: "table"; rows: PdfLayoutLine[] };

/** Groups PDF.js positioned text fragments into visual lines. */
export function buildPdfLayoutLines(items: readonly PdfLayoutItem[], pageWidth: number): PdfLayoutLine[] {
  const fragments = items
    .filter((item) => typeof item.str === "string" && item.str.trim().length > 0)
    .map((item) => {
      const transform = item.transform ?? [];
      const x = Number.isFinite(transform[4]) ? Number(transform[4]) : 0;
      const y = Number.isFinite(transform[5]) ? Number(transform[5]) : 0;
      const fontSize = Math.max(4, Math.min(96, Math.hypot(Number(transform[0] ?? 0), Number(transform[1] ?? 0)) || Math.abs(item.height ?? 10) || 10));
      const fontName = item.fontName ?? "";
      return {
        text: item.str!.replace(/[\t\r]+/g, " ").trim(),
        x,
        y,
        width: Math.max(0, item.width ?? 0),
        fontSize,
        bold: /bold|black|demi|semibold/i.test(fontName),
        italic: /italic|oblique/i.test(fontName),
        hasEOL: Boolean(item.hasEOL),
      };
    })
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const grouped: Array<typeof fragments> = [];
  for (const fragment of fragments) {
    const previous = grouped[grouped.length - 1];
    const lineTolerance = Math.max(2, fragment.fontSize * 0.35);
    if (previous && Math.abs(previous[0].y - fragment.y) <= lineTolerance) previous.push(fragment);
    else grouped.push([fragment]);
  }

  return grouped.map((group) => {
    group.sort((a, b) => a.x - b.x);
    let text = "";
    let right = group[0]?.x ?? 0;
    for (const fragment of group) {
      const gap = fragment.x - right;
      if (text && gap > Math.max(1.5, fragment.fontSize * 0.12) && !/\s$/.test(text) && !/^\s/.test(fragment.text)) text += " ";
      text += fragment.text;
      right = Math.max(right, fragment.x + fragment.width);
    }
    const x = Math.min(...group.map((item) => item.x));
    const lineRight = Math.max(...group.map((item) => item.x + item.width));
    const width = Math.max(0, lineRight - x);
    const fontSize = group.reduce((sum, item) => sum + item.fontSize, 0) / group.length;
    const center = x + width / 2;
    const alignment = Math.abs(center - pageWidth / 2) < pageWidth * 0.075
      ? "center"
      : lineRight > pageWidth * 0.82 ? "right" : "left";
    return {
      text: text.trim(),
      x,
      y: group[0]?.y ?? 0,
      width,
      fontSize,
      bold: group.some((item) => item.bold),
      italic: group.some((item) => item.italic),
      alignment,
      fragments: group.map(({ text: value, x: left, width: fragmentWidth, fontSize: size, bold, italic }) => ({
        text: value, x: left, width: fragmentWidth, fontSize: size, bold, italic,
      })),
    };
  });
}

/** Detects repeated column positions as simple native Word tables and labels headings. */
export function buildPdfLayoutBlocks(lines: readonly PdfLayoutLine[]): PdfLayoutBlock[] {
  if (!lines.length) return [];
  const sizes = lines.map((line) => line.fontSize).sort((a, b) => a - b);
  const medianSize = sizes[Math.floor(sizes.length / 2)] ?? 10;
  const blocks: PdfLayoutBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const first = lines[index];
    if (first.fragments.length >= 2) {
      const run = [first];
      let next = index + 1;
      while (next < lines.length && lines[next].fragments.length >= 2) {
        const candidate = lines[next];
        const anchorsMatch = first.fragments.length === candidate.fragments.length
          && first.fragments.every((fragment, column) => Math.abs(fragment.x - candidate.fragments[column].x) <= Math.max(10, medianSize));
        if (!anchorsMatch) break;
        run.push(candidate);
        next += 1;
      }
      if (run.length >= 2) {
        blocks.push({ kind: "table", rows: run });
        index += run.length;
        continue;
      }
    }

    const normalized = first.text.trim();
    const uppercase = normalized.length >= 3 && normalized === normalized.toLocaleUpperCase();
    const heading = normalized.length <= 120
      && (first.fontSize >= medianSize * 1.22 || (first.bold && (uppercase || first.fontSize >= medianSize * 1.08)));
    blocks.push({ kind: heading ? "heading" : "paragraph", line: first });
    index += 1;
  }
  return blocks;
}

/** Fallback layout for OCR text when a page has no selectable PDF text layer. */
export function buildPlainTextLayoutLines(value: string): PdfLayoutLine[] {
  return value.split(/\r?\n/).map((raw, index): PdfLayoutLine => {
    const text = raw.trim();
    const bold = text.length > 2 && text === text.toLocaleUpperCase();
    const fragment: PdfLayoutFragment = { text, x: 36, width: text.length * 5, fontSize: bold ? 14 : 10, bold, italic: false };
    return {
      text, x: 36, y: -index * 14, width: fragment.width, fontSize: fragment.fontSize,
      bold, italic: false, alignment: "left", fragments: text ? [fragment] : [],
    };
  }).filter((line) => line.text.length > 0);
}
