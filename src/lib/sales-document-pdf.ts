import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatMinorAmount } from "./money";
import type { DocumentTemplate } from "./document-template-catalog";

export interface SalesDocumentPdfData {
  organizationName: string;
  organizationLegalName?: string | null;
  organizationAddress?: string | null;
  organizationEmail?: string | null;
  organizationPhone?: string | null;
  documentNumber: string;
  documentLabel: string;
  statusLabel: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  lines: Array<{ description: string; quantity: string; unitPriceMinor: string; taxRate: string; totalMinor: string }>;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  notes: string | null;
  sourceLabel: string | null;
  organizationLogoDataUrl?: string | null;
  template?: DocumentTemplate;
}

function printable(value: string): string {
  return value
    .replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-")
    .replace(/…/g, "...").replace(/•/g, "-")
    .replace(/[^\x00-\xFF]/g, "?");
}

function wrapText(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = printable(value).split(/\s+/).filter(Boolean);
  const result: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? line + " " + word : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) result.push(line);
    line = "";
    let segment = "";
    for (const character of Array.from(word)) {
      const next = segment + character;
      if (segment && font.widthOfTextAtSize(next, size) > maxWidth) {
        result.push(segment);
        segment = character;
      } else {
        segment = next;
      }
    }
    line = segment;
  }
  if (line) result.push(line);
  return result.length ? result : [""];
}

export async function generateSalesDocumentPdf(data: SalesDocumentPdfData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${data.documentLabel} ${data.documentNumber}`);
  pdf.setAuthor(data.organizationName);
  pdf.setSubject("Document commercial PACTORA");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let organizationLogo: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  if (data.organizationLogoDataUrl) {
    try {
      const separator = data.organizationLogoDataUrl.indexOf(",");
      const mime = data.organizationLogoDataUrl.slice(0, separator);
      const imageBytes = Buffer.from(data.organizationLogoDataUrl.slice(separator + 1), "base64");
      if (mime === "data:image/png;base64") organizationLogo = await pdf.embedPng(imageBytes);
      else if (mime === "data:image/jpeg;base64") organizationLogo = await pdf.embedJpg(imageBytes);
    } catch {
      organizationLogo = null;
    }
  }
  const pageSize: [number, number] = [595.28, 841.89];
  const margin = 42;
  const ink = rgb(0.12, 0.15, 0.21);
  const muted = rgb(0.39, 0.43, 0.49);
  const hex = data.template?.accent ?? "#8A6A3E";
  const accent = rgb(Number.parseInt(hex.slice(1, 3), 16) / 255, Number.parseInt(hex.slice(3, 5), 16) / 255, Number.parseInt(hex.slice(5, 7), 16) / 255);
  const mutedHex = data.template?.muted ?? "#776B5A";
  const templateMuted = rgb(Number.parseInt(mutedHex.slice(1, 3), 16) / 255, Number.parseInt(mutedHex.slice(3, 5), 16) / 255, Number.parseInt(mutedHex.slice(5, 7), 16) / 255);
  const paperHex = data.template?.paper ?? "#FFFFFF";
  const paperColor = rgb(Number.parseInt(paperHex.slice(1, 3), 16) / 255, Number.parseInt(paperHex.slice(3, 5), 16) / 255, Number.parseInt(paperHex.slice(5, 7), 16) / 255);
  let page!: PDFPage;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage(pageSize);
    y = 800;
    page.drawRectangle({ x: 0, y: 0, width: pageSize[0], height: pageSize[1], color: paperColor });
    if (data.template?.header === "band") {
      page.drawRectangle({ x: 0, y: 720, width: pageSize[0], height: 122, color: accent });
      const organizationX = organizationLogo ? margin + 46 : margin;
      if (organizationLogo) {
        const scale = Math.min(36 / organizationLogo.width, 36 / organizationLogo.height);
        page.drawImage(organizationLogo, { x: margin, y: 746, width: organizationLogo.width * scale, height: organizationLogo.height * scale });
      }
      page.drawText(printable(data.organizationLegalName || data.organizationName), { x: organizationX, y: 758, size: 16, font: bold, color: rgb(1, 1, 1), maxWidth: 310 - (organizationX - margin) });
      if (data.organizationAddress) page.drawText(printable(data.organizationAddress), { x: organizationX, y: 746, size: 7, font: regular, color: rgb(1, 1, 1), maxWidth: 300 - (organizationX - margin) });
      page.drawText("PACTORA · DOCUMENT COMMERCIAL", { x: margin, y: 741, size: 7, font: regular, color: rgb(1, 1, 1) });
      page.drawText(printable(data.documentLabel.toUpperCase()), { x: 380, y: 758, size: 12, font: bold, color: rgb(1, 1, 1), maxWidth: 170 });
      page.drawText(printable(data.documentNumber), { x: 380, y: 739, size: 9, font: bold, color: rgb(1, 1, 1), maxWidth: 170 });
      page.drawText(printable(data.statusLabel), { x: 380, y: 724, size: 8, font: regular, color: rgb(1, 1, 1), maxWidth: 170 });
    } else {
      page.drawRectangle({ x: margin, y: 790, width: pageSize[0] - margin * 2, height: data.template?.border === "double" ? 4 : 3, color: accent });
      const organizationX = organizationLogo ? margin + 46 : margin;
      if (organizationLogo) {
        const scale = Math.min(36 / organizationLogo.width, 36 / organizationLogo.height);
        page.drawImage(organizationLogo, { x: margin, y: 746, width: organizationLogo.width * scale, height: organizationLogo.height * scale });
      }
      page.drawText(printable(data.organizationLegalName || data.organizationName), { x: organizationX, y: 758, size: 16, font: bold, color: ink, maxWidth: 310 - (organizationX - margin) });
      if (data.organizationAddress) page.drawText(printable(data.organizationAddress), { x: organizationX, y: 746, size: 7, font: regular, color: templateMuted, maxWidth: 300 - (organizationX - margin) });
      page.drawText("PACTORA · DOCUMENT COMMERCIAL", { x: margin, y: 741, size: 7, font: regular, color: templateMuted });
      page.drawText(printable(data.documentLabel.toUpperCase()), { x: 380, y: 758, size: 12, font: bold, color: accent, maxWidth: 170 });
      page.drawText(printable(data.documentNumber), { x: 380, y: 739, size: 9, font: bold, color: ink, maxWidth: 170 });
      page.drawText(printable(data.statusLabel), { x: 380, y: 724, size: 8, font: regular, color: templateMuted, maxWidth: 170 });
      page.drawLine({ start: { x: margin, y: 710 }, end: { x: pageSize[0] - margin, y: 710 }, thickness: 0.7, color: rgb(0.86, 0.87, 0.90) });
    }
    y = 686;
  };
  const ensure = (height: number) => { if (y - height < 62) newPage(); };
  const drawWrapped = (value: string, x: number, size: number, font: PDFFont, maxWidth: number, color = ink, lineHeight = size + 4) => {
    const rows = wrapText(value, font, size, maxWidth);
    for (const row of rows) {
      // Paginate per line: a long note must never be drawn below the printable page area.
      ensure(lineHeight);
      page.drawText(row, { x, y, size, font, color, maxWidth });
      y -= lineHeight;
    }
  };

  newPage();
  page.drawText("ÉMIS LE", { x: margin, y, size: 7, font: bold, color: muted });
  page.drawText(printable(data.issueDate), { x: margin, y: y - 17, size: 10, font: regular, color: ink });
  page.drawText("ÉCHÉANCE", { x: 250, y, size: 7, font: bold, color: muted });
  page.drawText(printable(data.dueDate ?? "Sans échéance"), { x: 250, y: y - 17, size: 10, font: regular, color: ink });
  y -= 48;
  page.drawText("DESTINATAIRE", { x: margin, y, size: 7, font: bold, color: muted });
  y -= 18;
  drawWrapped(data.contactName ?? "Client non renseigné", margin, 11, bold, 480);
  for (const detail of [data.contactEmail, data.contactPhone, data.contactAddress]) {
    if (detail) drawWrapped(detail, margin, 8, regular, 480, muted, 11);
  }
  y -= 14;

  const columns = { description: margin, quantity: 335, unit: 390, tax: 465, total: 515 };
  const tableHeader = () => {
    ensure(30);
    page.drawRectangle({ x: margin, y: y - 7, width: pageSize[0] - margin * 2, height: 25, color: rgb(0.95, 0.95, 0.97) });
    page.drawText("DÉSIGNATION", { x: columns.description, y, size: 7, font: bold, color: muted });
    page.drawText("QTÉ", { x: columns.quantity, y, size: 7, font: bold, color: muted });
    page.drawText("PU", { x: columns.unit, y, size: 7, font: bold, color: muted });
    page.drawText("TAXE", { x: columns.tax, y, size: 7, font: bold, color: muted });
    page.drawText("TOTAL", { x: columns.total, y, size: 7, font: bold, color: muted });
    y -= 23;
  };
  tableHeader();
  for (const line of data.lines) {
    const descriptionRows = wrapText(line.description, regular, 8, 220);
    let rowOffset = 0;
    let firstChunk = true;
    while (rowOffset < descriptionRows.length) {
      const availableHeight = y - 62 - 4;
      if (availableHeight < 22) {
        newPage();
        tableHeader();
        continue;
      }
      const rowsPerPage = Math.max(1, Math.floor((availableHeight - 8) / 11));
      const chunk = descriptionRows.slice(rowOffset, rowOffset + rowsPerPage);
      const rowHeight = Math.max(22, chunk.length * 11 + 8);
      chunk.forEach((row, index) => page.drawText(row, {
        x: columns.description,
        y: y - index * 11,
        size: 8,
        font: regular,
        color: ink,
        maxWidth: 220,
      }));
      if (firstChunk) {
        page.drawText(printable(line.quantity), { x: columns.quantity, y, size: 7, font: regular, color: ink, maxWidth: 48 });
        page.drawText(printable(formatMinorAmount(BigInt(line.unitPriceMinor), data.currency)), { x: columns.unit, y, size: 7, font: regular, color: ink, maxWidth: 70 });
        page.drawText(printable(line.taxRate + "%"), { x: columns.tax, y, size: 7, font: regular, color: ink, maxWidth: 42 });
        page.drawText(printable(formatMinorAmount(BigInt(line.totalMinor), data.currency)), { x: columns.total, y, size: 7, font: bold, color: ink, maxWidth: 60 });
        firstChunk = false;
      } else {
        page.drawText("(suite)", { x: columns.description, y: y - chunk.length * 11, size: 6, font: regular, color: muted });
      }
      y -= rowHeight;
      page.drawLine({ start: { x: margin, y: y + 3 }, end: { x: pageSize[0] - margin, y: y + 3 }, thickness: 0.35, color: rgb(0.91, 0.92, 0.94) });
      rowOffset += chunk.length;
      if (rowOffset < descriptionRows.length) {
        newPage();
        tableHeader();
      }
    }
  }

  ensure(112);
  y -= 12;
  const totalX = 370;
  for (const [label, amount, isTotal] of [
    ["Sous-total", data.subtotalMinor, false],
    ["Taxes", data.taxMinor, false],
    ["TOTAL À PAYER", data.totalMinor, true],
  ] as const) {
    const size = isTotal ? 11 : 9;
    page.drawText(label, { x: totalX, y, size, font: isTotal ? bold : regular, color: isTotal ? accent : muted });
    const amountText = printable(formatMinorAmount(BigInt(amount), data.currency));
    page.drawText(amountText, { x: 465, y, size, font: isTotal ? bold : regular, color: isTotal ? accent : ink, maxWidth: 88 });
    y -= isTotal ? 25 : 18;
  }
  if (data.sourceLabel || data.notes) {
    ensure(42);
    y -= 8;
    drawWrapped(data.sourceLabel ?? "", margin, 8, regular, 490, muted, 11);
    drawWrapped(data.notes ?? "", margin, 8, regular, 490, ink, 11);
  }
  for (const current of pdf.getPages()) {
    current.drawLine({ start: { x: margin, y: 45 }, end: { x: pageSize[0] - margin, y: 45 }, thickness: 0.5, color: rgb(0.86, 0.87, 0.90) });
    current.drawText(printable([data.organizationLegalName || data.organizationName, data.organizationAddress, data.organizationEmail, data.organizationPhone].filter(Boolean).join(" · ")), { x: margin, y: 30, size: 6.5, font: regular, color: muted, maxWidth: 440 });
    current.drawText("PACTORA", { x: 500, y: 30, size: 7, font: bold, color: accent });
  }
  return pdf.save();
}
