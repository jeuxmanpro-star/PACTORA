import {
  AlignmentType,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { PactPackage } from "@/lib/pact-package";

function safeText(value: unknown): string {
  return String(value ?? "").replace(/\u0000/g, "").slice(0, 10000);
}
function color(value: unknown, fallback = "172033"): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.slice(1) : fallback;
}
function paragraphAlignment(value: unknown) {
  if (value === "center") return AlignmentType.CENTER;
  if (value === "right") return AlignmentType.RIGHT;
  if (value === "justify") return AlignmentType.JUSTIFIED;
  return AlignmentType.LEFT;
}
function textParagraphs(element: Record<string, unknown>): Paragraph[] {
  const lines = safeText(element.text).split(/\r?\n/).slice(0, 500);
  const fontSize = Math.max(4, Math.min(96, Number(element.fontSize ?? 12)));
  const run = (text: string) => new TextRun({
    text,
    bold: element.fontWeight === "bold",
    italics: element.fontStyle === "italic",
    underline: element.textDecoration === "underline" ? {} : undefined,
    strike: element.textDecoration === "line-through",
    size: Math.round(fontSize * 2),
    color: color(element.color),
    font: typeof element.fontFamily === "string" ? element.fontFamily.slice(0, 80) : "Arial",
  });
  return lines.map((line) => new Paragraph({
    children: [run(line)],
    alignment: paragraphAlignment(element.textAlign ?? element.alignment),
    spacing: { after: 80 },
  }));
}
function tableBlock(rows: unknown[][]): Table | null {
  const normalized = rows.slice(0, 100).map((row) => Array.isArray(row) ? row.slice(0, 20) : []);
  const columnCount = Math.max(0, ...normalized.map((row) => row.length));
  if (!columnCount || !normalized.length) return null;
  const tableRows = normalized.map((row) => new TableRow({
    children: Array.from({ length: columnCount }, (_, index) => new TableCell({
      children: [new Paragraph(safeText(row[index] ?? ""))],
      width: { size: 100 / columnCount, type: WidthType.PERCENTAGE },
    })),
  }));
  return new Table({
    rows: tableRows,
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: Array.from({ length: columnCount }, () => Math.floor(9360 / columnCount)),
  });
}

/**
 * Exports the editable content of a PACT package to a reflowable DOCX.
 * Absolute canvas coordinates and decorative vector shapes are not represented
 * by Word paragraphs; text, tables, and PNG/JPEG images are retained in reading order.
 */
export async function exportPactPackageToDocx(parsed: PactPackage): Promise<Buffer> {
  const pages = parsed.manifest.document.pages;
  const assets = new Map(parsed.assets);
  const children: Array<Paragraph | Table> = [];

  for (const [pageIndex, page] of pages.entries()) {
    if (pageIndex > 0) children.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun("")] }));
    const pageElements = parsed.manifest.document.elements
      .filter((element) => element.pageId === page.id)
      .sort((a, b) => Number(a.zIndex ?? 0) - Number(b.zIndex ?? 0));

    for (const element of pageElements) {
      if (element.kind === "text") {
        children.push(...textParagraphs(element));
      } else if (element.kind === "table" && Array.isArray(element.rows)) {
        const table = tableBlock(element.rows as unknown[][]);
        if (table) children.push(table);
      } else if (element.kind === "image" || element.kind === "stamp") {
        const assetPath = String(element.assetPath ?? "");
        const meta = parsed.manifest.assets.find((asset) => asset.path === assetPath);
        const bytes = assets.get(assetPath);
        if (!meta || !bytes) continue;
        if (meta.mediaType === "image/webp") {
          throw new Error("Une image WebP doit être convertie en PNG ou JPEG avant l’export Word.");
        }
        const maxWidth = Math.max(24, Math.min(720, Number(element.width) * 96 / 72));
        const maxHeight = Math.max(24, Math.min(720, Number(element.height) * 96 / 72));
        children.push(new Paragraph({
          children: [new ImageRun({
            type: meta.mediaType === "image/png" ? "png" : "jpg",
            data: Buffer.from(bytes),
            transformation: { width: maxWidth, height: maxHeight },
          })],
          spacing: { after: 100 },
        }));
      }
    }
  }

  const firstPage = pages[0];
  const doc = new Document({
    title: parsed.manifest.document.title,
    creator: "PACTORA",
    description: "Export du contenu éditable PACTORA au format Office Open XML.",
    sections: [{
      properties: firstPage ? {
        page: {
          size: {
            width: Math.round(firstPage.widthPt * 20),
            height: Math.round(firstPage.heightPt * 20),
          },
          margin: { top: 720, right: 720, bottom: 720, left: 720 },
        },
      } : undefined,
      children: children.length ? children : [new Paragraph("")],
    }],
  });
  return Packer.toBuffer(doc);
}
