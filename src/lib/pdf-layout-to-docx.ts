import {
  AlignmentType,
  HeadingLevel,
  ImageRun,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { PdfLayoutBlock, PdfLayoutLine } from "./pdf-layout";

export interface PdfDocxPage {
  pageNumber: number;
  pageWidth: number;
  text: string;
  blocks: PdfLayoutBlock[];
  image?: Uint8Array;
  imageWidth?: number;
  imageHeight?: number;
}

function paragraphForLine(line: PdfLayoutLine): Paragraph {
  const alignment = line.alignment === "center"
    ? AlignmentType.CENTER
    : line.alignment === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT;
  const runs = line.fragments.length
    ? line.fragments.map((fragment) => new TextRun({
        text: fragment.text,
        bold: fragment.bold,
        italics: fragment.italic,
        size: Math.max(16, Math.round(fragment.fontSize * 2)),
      }))
    : [new TextRun({ text: line.text, size: Math.max(16, Math.round(line.fontSize * 2)) })];
  return new Paragraph({
    children: runs,
    alignment,
    indent: { left: Math.max(0, Math.round((line.x - 36) * 20)) },
    spacing: { before: 0, after: 90 },
  });
}

function tableForRows(rows: PdfLayoutLine[]): Table {
  const columnCount = Math.max(1, ...rows.map((row) => row.fragments.length));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((row) => new TableRow({
      children: Array.from({ length: columnCount }, (_, column) => {
        const fragment = row.fragments[column];
        return new TableCell({
          children: [new Paragraph({
            children: fragment
              ? [new TextRun({
                  text: fragment.text,
                  bold: fragment.bold,
                  italics: fragment.italic,
                  size: Math.max(16, Math.round(fragment.fontSize * 2)),
                })]
              : [new TextRun("")],
          })],
        });
      }),
    })),
  });
}

/**
 * Produces a review-friendly DOCX: a compact visual snapshot of each source page
 * plus editable reconstructed Word paragraphs, headings and simple ruled tables.
 * The snapshot preserves the original graphics/images; the editable layer is best effort.
 */
export function createPdfDocxSections(pages: PdfDocxPage[]) {
  const children: Array<Paragraph | Table> = [];
  for (const [pageIndex, page] of pages.entries()) {
    children.push(new Paragraph({
      text: `Page ${page.pageNumber} — aperçu du document original`,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 100 },
    }));
    if (page.image && page.imageWidth && page.imageHeight) {
      const width = Math.min(260, page.imageWidth);
      const height = Math.max(1, Math.round(width * page.imageHeight / page.imageWidth));
      children.push(new Paragraph({
        children: [new ImageRun({
          data: Buffer.from(page.image),
          type: "png",
          transformation: { width, height },
        })],
        spacing: { after: 160 },
      }));
    }
    children.push(new Paragraph({
      text: `Contenu modifiable — page ${page.pageNumber}`,
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 100, after: 100 },
    }));
    if (!page.blocks.length && page.text.trim()) {
      children.push(new Paragraph({ text: page.text }));
    }
    for (const block of page.blocks) {
      if (block.kind === "table") {
        children.push(tableForRows(block.rows));
      } else if (block.kind === "heading") {
        children.push(new Paragraph({
          children: [new TextRun({
            text: block.line.text,
            bold: true,
            size: Math.max(22, Math.round(block.line.fontSize * 2)),
          })],
          heading: block.line.fontSize > 18 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
          spacing: { before: 140, after: 80 },
          indent: { left: Math.max(0, Math.round((block.line.x - 36) * 20)) },
        }));
      } else {
        children.push(paragraphForLine(block.line));
      }
    }
    if (pageIndex < pages.length - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
  }
  return [{
    properties: {
      page: {
        margin: { top: 720, right: 720, bottom: 720, left: 720 },
      },
    },
    children,
  }];
}
