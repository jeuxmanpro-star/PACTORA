import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { getDocumentStatusLabel, getDocumentTypeLabel } from "./document-presentation";
import { formatMinorAmount } from "./money";

export interface SalesDocumentPdfLine {
  description: string;
  quantity: string | number;
  unitPriceMinor: string | number | bigint;
  taxRate: string | number;
  lineTotalMinor: string | number | bigint;
}

export interface SalesDocumentPdfData {
  documentType: string;
  status: string;
  documentNumber: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  subtotalMinor: string | number | bigint;
  taxMinor: string | number | bigint;
  totalMinor: string | number | bigint;
  notes: string | null;
  /** Number of the quote or invoice this document derives from, if any. */
  sourceDocumentNumber: string | null;
  issuer: {
    name: string;
    legalName: string | null;
    addressLines: string[];
    email: string | null;
    phone: string | null;
  };
  customer: { name: string; email: string | null; phone: string | null; address: string | null } | null;
  lines: SalesDocumentPdfLine[];
}

const PAGE = { width: 595.28, height: 841.89, margin: 42 } as const;
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;
const FOOTER_LIMIT = 70;
const ink = rgb(0.1, 0.11, 0.16);
const muted = rgb(0.42, 0.45, 0.52);
const rule = rgb(0.84, 0.85, 0.88);
const accent = rgb(0.72, 0.18, 0.2);

const winAnsiExtras = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

/** Standard PDF fonts only cover WinAnsi. Anything else must be replaced, never thrown on. */
export function toWinAnsiText(value: string): string {
  let result = "";
  for (const character of value.normalize("NFC")) {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code === 0x202f || code === 0xa0 || code === 0x2009 || code === 0x9) result += " ";
    else if (code < 0x20 || code === 0x7f) result += " ";
    else if (code <= 0x7e || (code >= 0xa1 && code <= 0xff) || winAnsiExtras.has(character)) result += character;
    else result += "?";
  }
  return result;
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(date);
}

function formatQuantity(value: string | number): string {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString("fr-FR", { maximumFractionDigits: 4 }) : String(value);
}

function formatTaxRate(value: string | number): string {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %` : `${value} %`;
}

/** Greedy word wrap that also breaks words longer than the available width. */
export function wrapText(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.split(/\r?\n/)) {
    const words = toWinAnsiText(paragraph).split(" ").filter(Boolean);
    let current = "";
    for (let word of words) {
      while (font.widthOfTextAtSize(word, size) > maxWidth) {
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut -= 1;
        if (current) { lines.push(current); current = ""; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) current = candidate;
      else { lines.push(current); current = word; }
    }
    lines.push(current);
  }
  while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

const columns = [
  { label: "DÉSIGNATION", x: PAGE.margin, width: 236, align: "left" },
  { label: "QTÉ", x: PAGE.margin + 244, width: 48, align: "right" },
  { label: "PRIX UNITAIRE", x: PAGE.margin + 300, width: 82, align: "right" },
  { label: "TAXE", x: PAGE.margin + 390, width: 38, align: "right" },
  { label: "TOTAL", x: PAGE.margin + 436, width: CONTENT_WIDTH - 436, align: "right" },
] as const;

const watermarks: Record<string, string> = { draft: "BROUILLON", void: "ANNULÉ" };

export async function generateSalesDocumentPdf(data: SalesDocumentPdfData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const typeLabel = getDocumentTypeLabel(data.documentType);
  const issuerName = data.issuer.legalName?.trim() || data.issuer.name;
  pdf.setTitle(toWinAnsiText(`${typeLabel} ${data.documentNumber}`));
  pdf.setAuthor(toWinAnsiText(issuerName));
  pdf.setCreator("PACTORA");
  pdf.setProducer("PACTORA");

  let page: PDFPage = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  const draw = (value: string, x: number, atY: number, size = 9, font = regular, color = ink) =>
    page.drawText(toWinAnsiText(value), { x, y: atY, size, font, color });
  const drawRight = (value: string, right: number, atY: number, size = 9, font = regular, color = ink) => {
    const safe = toWinAnsiText(value);
    page.drawText(safe, { x: right - font.widthOfTextAtSize(safe, size), y: atY, size, font, color });
  };
  const line = (atY: number, color = rule) =>
    page.drawLine({ start: { x: PAGE.margin, y: atY }, end: { x: PAGE.width - PAGE.margin, y: atY }, thickness: 0.7, color });
  const tableHeader = () => {
    for (const column of columns) {
      if (column.align === "right") drawRight(column.label, column.x + column.width, y, 7, bold, muted);
      else draw(column.label, column.x, y, 7, bold, muted);
    }
    y -= 8; line(y); y -= 16;
  };
  const newPage = (withTableHeader: boolean) => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - PAGE.margin;
    draw(`${typeLabel} ${data.documentNumber} (suite)`, PAGE.margin, y, 9, bold, muted);
    y -= 26;
    if (withTableHeader) tableHeader();
  };
  const ensure = (height: number, withTableHeader = false) => { if (y - height < FOOTER_LIMIT) newPage(withTableHeader); };

  // Header: issuer on the left, document identity on the right.
  page.drawRectangle({ x: PAGE.margin, y, width: CONTENT_WIDTH, height: 2, color: accent });
  y -= 30;
  const right = PAGE.width - PAGE.margin;
  drawRight(typeLabel.toUpperCase(), right, y, 20, bold);
  drawRight(data.documentNumber, right, y - 18, 10, bold);
  drawRight(`Statut : ${getDocumentStatusLabel(data.status)}`, right, y - 32, 8, regular, muted);
  for (const [index, nameLine] of wrapText(issuerName, bold, 15, 290).slice(0, 2).entries()) draw(nameLine, PAGE.margin, y - index * 18, 15, bold);
  let issuerY = y - (wrapText(issuerName, bold, 15, 290).length > 1 ? 36 : 18);
  const issuerDetails = [...data.issuer.addressLines, data.issuer.email, data.issuer.phone].filter((value): value is string => Boolean(value?.trim()));
  for (const detail of issuerDetails.slice(0, 6)) {
    draw(wrapText(detail, regular, 8.5, 290)[0] ?? "", PAGE.margin, issuerY, 8.5, regular, muted);
    issuerY -= 12;
  }
  y = Math.min(issuerY, y - 46) - 10;
  line(y); y -= 22;

  // Customer and dates.
  draw("DESTINATAIRE", PAGE.margin, y, 7, bold, muted);
  draw("DATE D'ÉMISSION", 360, y, 7, bold, muted);
  draw(formatDate(data.issueDate), 360, y - 14, 10);
  if (data.dueDate) {
    draw(data.documentType === "quote" ? "VALABLE JUSQU'AU" : "ÉCHÉANCE", 360, y - 34, 7, bold, muted);
    draw(formatDate(data.dueDate), 360, y - 48, 10);
  }
  if (data.sourceDocumentNumber) {
    const sourceY = data.dueDate ? y - 68 : y - 34;
    draw(data.documentType === "credit_note" ? "FACTURE CONCERNÉE" : "DOCUMENT D'ORIGINE", 360, sourceY, 7, bold, muted);
    draw(data.sourceDocumentNumber, 360, sourceY - 14, 10);
  }
  let customerY = y - 15;
  if (data.customer) {
    for (const nameLine of wrapText(data.customer.name, bold, 11, 290).slice(0, 2)) { draw(nameLine, PAGE.margin, customerY, 11, bold); customerY -= 14; }
    const details = [...(data.customer.address ? wrapText(data.customer.address, regular, 8.5, 290).slice(0, 3) : []), data.customer.email, data.customer.phone].filter((value): value is string => Boolean(value?.trim()));
    for (const detail of details) { draw(wrapText(detail, regular, 8.5, 290)[0] ?? "", PAGE.margin, customerY, 8.5, regular, muted); customerY -= 12; }
  } else {
    draw("Client non renseigné", PAGE.margin, customerY, 10, regular, muted); customerY -= 14;
  }
  y = Math.min(customerY, y - (data.sourceDocumentNumber ? 100 : 66)) - 16;

  // Lines.
  tableHeader();
  if (data.lines.length === 0) { draw("Aucune ligne sur ce document.", PAGE.margin, y, 9, regular, muted); y -= 18; }
  for (const item of data.lines) {
    const description = wrapText(item.description, regular, 9, columns[0].width);
    const height = description.length * 12 + 8;
    ensure(height, true);
    description.forEach((text, index) => draw(text, columns[0].x, y - index * 12, 9));
    drawRight(formatQuantity(item.quantity), columns[1].x + columns[1].width, y);
    drawRight(formatMinorAmount(BigInt(String(item.unitPriceMinor)), data.currency), columns[2].x + columns[2].width, y);
    drawRight(formatTaxRate(item.taxRate), columns[3].x + columns[3].width, y);
    drawRight(formatMinorAmount(BigInt(String(item.lineTotalMinor)), data.currency), columns[4].x + columns[4].width, y, 9, bold);
    y -= height - 4;
    line(y + 6, rgb(0.93, 0.93, 0.95));
    y -= 8;
  }

  // Totals stay together on one page.
  ensure(96);
  y -= 6;
  const totals: [string, string][] = [
    ["Sous-total hors taxes", formatMinorAmount(BigInt(String(data.subtotalMinor)), data.currency)],
    ["Taxes", formatMinorAmount(BigInt(String(data.taxMinor)), data.currency)],
  ];
  for (const [label, value] of totals) { draw(label, 340, y, 9, regular, muted); drawRight(value, right, y); y -= 16; }
  page.drawRectangle({ x: 330, y: y - 14, width: right - 330, height: 30, color: rgb(0.96, 0.96, 0.97) });
  draw(data.documentType === "credit_note" ? "TOTAL DE L'AVOIR" : "TOTAL TTC", 340, y - 4, 9, bold);
  drawRight(formatMinorAmount(BigInt(String(data.totalMinor)), data.currency), right - 8, y - 5, 13, bold);
  y -= 44;

  if (data.notes?.trim()) {
    const notes = wrapText(data.notes.trim(), regular, 9, CONTENT_WIDTH);
    ensure(30);
    draw("NOTES", PAGE.margin, y, 7, bold, muted); y -= 14;
    for (const text of notes) { ensure(12); draw(text, PAGE.margin, y, 9); y -= 12; }
  }

  // Watermark and footer on every page, once the page count is known.
  const watermark = watermarks[data.status];
  const pages = pdf.getPages();
  pages.forEach((current, index) => {
    page = current;
    if (watermark) {
      current.drawText(toWinAnsiText(watermark), { x: 110, y: 250, size: 86, font: bold, color: rgb(0.8, 0.2, 0.22), opacity: 0.13, rotate: degrees(42) });
    }
    line(54);
    draw(issuerName.slice(0, 80), PAGE.margin, 40, 7.5, regular, muted);
    drawRight(`Page ${index + 1} / ${pages.length}`, right, 40, 7.5, regular, muted);
    if (watermark) draw(data.status === "draft" ? "Document non émis, sans valeur commerciale." : "Document annulé.", PAGE.margin, 28, 7.5, bold, accent);
  });

  return pdf.save();
}
