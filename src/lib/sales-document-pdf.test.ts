import { inflateSync } from "node:zlib";
import { PDFDocument, PDFRawStream, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { generateSalesDocumentPdf, toWinAnsiText, wrapText, type SalesDocumentPdfData } from "./sales-document-pdf";

const invoice: SalesDocumentPdfData = {
  documentType: "invoice",
  status: "sent",
  documentNumber: "FAC-2026-0042",
  issueDate: "2026-12-20",
  dueDate: "2027-01-19",
  currency: "XOF",
  subtotalMinor: "1250000",
  taxMinor: "225000",
  totalMinor: "1475000",
  notes: "Paiement par virement ou Mobile Money.",
  sourceDocumentNumber: "DEV-2026-0017",
  issuer: { name: "Atelier Sahel", legalName: "Atelier Sahel SARL", addressLines: ["12 avenue Kwame Nkrumah", "Ouagadougou, BF"], email: "contact@atelier.example", phone: "+226 70 00 00 00" },
  customer: { name: "Société Bénéficiaire", email: "achats@client.example", phone: null, address: "Secteur 4\nBobo-Dioulasso" },
  lines: [
    { description: "Étude et conception", quantity: "2.5", unitPriceMinor: "400000", taxRate: "18", lineTotalMinor: "1180000" },
    { description: "Déplacement", quantity: 1, unitPriceMinor: 250000n, taxRate: 18, lineTotalMinor: "295000" },
  ],
};

/** Every text operand drawn by pdf-lib, decoded from the compressed content streams. */
async function drawnText(bytes: Uint8Array): Promise<string> {
  const pdf = await PDFDocument.load(bytes);
  let text = "";
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    let content: string;
    try { content = inflateSync(Buffer.from(object.contents)).toString("latin1"); } catch { continue; }
    for (const match of content.matchAll(/<([0-9A-Fa-f]+)> Tj/g)) text += `${Buffer.from(match[1], "hex").toString("latin1")}\n`;
  }
  return text;
}

describe("PDF des documents commerciaux", () => {
  it("produit un PDF valide qui reprend exactement les montants enregistrés", async () => {
    const bytes = await generateSalesDocumentPdf(invoice);
    expect(Buffer.from(bytes.subarray(0, 5)).toString("ascii")).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Facture FAC-2026-0042");
    const text = await drawnText(bytes);
    for (const expected of ["FACTURE", "FAC-2026-0042", "Atelier Sahel SARL", "Société Bénéficiaire", "Bobo-Dioulasso", "Étude et conception", "2,5", "18 %", "1 250 000 XOF", "225 000 XOF", "1 475 000 XOF", "20 décembre 2026", "19 janvier 2027", "DEV-2026-0017", "Paiement par virement ou Mobile Money.", "Page 1 / 1"]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain("BROUILLON");
  });

  it("marque un brouillon et un document annulé pour qu'ils ne passent pas pour émis", async () => {
    const draft = await drawnText(await generateSalesDocumentPdf({ ...invoice, status: "draft" }));
    expect(draft).toContain("BROUILLON");
    expect(draft).toContain("sans valeur commerciale");
    const voided = await drawnText(await generateSalesDocumentPdf({ ...invoice, status: "void" }));
    expect(voided).toContain("ANNULÉ");
  });

  it("adapte les libellés au devis et à l'avoir", async () => {
    const quote = await drawnText(await generateSalesDocumentPdf({ ...invoice, documentType: "quote", sourceDocumentNumber: null }));
    expect(quote).toContain("DEVIS");
    expect(quote).toContain("VALABLE JUSQU'AU");
    expect(quote).not.toContain("DOCUMENT D'ORIGINE");
    const credit = await drawnText(await generateSalesDocumentPdf({ ...invoice, documentType: "credit_note" }));
    expect(credit).toContain("AVOIR");
    expect(credit).toContain("FACTURE CONCERNÉE");
    expect(credit).toContain("TOTAL DE L'AVOIR");
  });

  it("pagine les longs documents sans perdre de ligne ni les totaux", async () => {
    const lines = Array.from({ length: 90 }, (_, index) => ({ description: `Prestation numéro ${index + 1}`, quantity: 1, unitPriceMinor: 1000, taxRate: 0, lineTotalMinor: 1000 }));
    const bytes = await generateSalesDocumentPdf({ ...invoice, lines, subtotalMinor: 90000, taxMinor: 0, totalMinor: 90000 });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const text = await drawnText(bytes);
    for (let index = 1; index <= 90; index += 1) expect(text).toContain(`Prestation numéro ${index}\n`);
    expect(text).toContain("90 000 XOF");
    expect(text).toContain(`Page ${pdf.getPageCount()} / ${pdf.getPageCount()}`);
    expect(text).toContain("(suite)");
  });

  it("accepte les devises à décimales, l'absence de client et de lignes", async () => {
    const text = await drawnText(await generateSalesDocumentPdf({ ...invoice, currency: "EUR", subtotalMinor: 10050, taxMinor: 2010, totalMinor: 12060, customer: null, lines: [], dueDate: null, notes: null }));
    expect(text).toContain("120,60 EUR");
    expect(text).toContain("Client non renseigné");
    expect(text).toContain("Aucune ligne sur ce document.");
  });

  it("ne plante pas sur des caractères hors WinAnsi ou des mots interminables", async () => {
    const bytes = await generateSalesDocumentPdf({ ...invoice, notes: "Merci 🙏 — 谢谢\tà bientôt", lines: [{ ...invoice.lines[0], description: `${"X".repeat(400)} fin` }] });
    const text = await drawnText(bytes);
    expect(text).toContain("fin");
    expect(toWinAnsiText("1\u202f000\u00a0€ 🙏 œ")).toBe("1 000 € ? œ");
  });

  it("coupe le texte à la largeur demandée", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const lines = wrapText("un deux trois quatre cinq six sept huit neuf dix", font, 10, 60);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(font.widthOfTextAtSize(line, 10)).toBeLessThanOrEqual(60);
    expect(lines.join(" ")).toBe("un deux trois quatre cinq six sept huit neuf dix");
  });
});
