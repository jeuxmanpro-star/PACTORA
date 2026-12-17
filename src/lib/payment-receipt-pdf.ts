import { formatMinorAmount } from "@/lib/money";

export interface PaymentReceiptPdfData {
  receiptNumber: string;
  issueDate: string;
  amountMinor: string | number | bigint;
  currency: string;
  paymentMethod: string;
  paymentReference: string | null;
  documentNumber: string;
  organizationName: string;
  payerName: string;
  payerEmail: string | null;
  payerPhone: string | null;
  payerAddress: string | null;
  paymentRecordedAt: string;
  issuedAt: string;
}

const winAnsiSpecial = new Map<string, number>([
  ["€", 0x80], ["‚", 0x82], ["ƒ", 0x83], ["„", 0x84], ["…", 0x85],
  ["†", 0x86], ["‡", 0x87], ["ˆ", 0x88], ["‰", 0x89], ["Š", 0x8a],
  ["‹", 0x8b], ["Œ", 0x8c], ["Ž", 0x8e], ["‘", 0x91], ["’", 0x92],
  ["“", 0x93], ["”", 0x94], ["•", 0x95], ["–", 0x96], ["—", 0x97],
  ["˜", 0x98], ["™", 0x99], ["š", 0x9a], ["›", 0x9b], ["œ", 0x9c],
  ["ž", 0x9e], ["Ÿ", 0x9f],
]);

export function encodeWinAnsiHex(value: string): string {
  const bytes: number[] = [];
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0x3f;
    if (winAnsiSpecial.has(character)) bytes.push(winAnsiSpecial.get(character)!);
    else if (code <= 0xff) bytes.push(code);
    else bytes.push(0x3f);
  }
  return bytes.map(byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function safeDate(value: string, withTime = false): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", withTime
    ? { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }
    : { dateStyle: "long", timeZone: "UTC" }).format(date);
}

function text(x: number, y: number, value: string, size = 10, font = "F1"): string {
  return \`BT /\${font} \${size} Tf 1 0 0 1 \${x} \${y} Tm <\${encodeWinAnsiHex(value)}> Tj ET\\n\`;
}

export function generatePaymentReceiptPdf(receipt: PaymentReceiptPdfData): Uint8Array {
  const methodLabels: Record<string, string> = {
    cash: "Espèces", bank_transfer: "Virement bancaire", mobile_money: "Mobile Money",
    card: "Carte", cheque: "Chèque", other: "Autre",
  };
  const amount = formatMinorAmount(BigInt(String(receipt.amountMinor)), receipt.currency);
  const lines: string[] = [];
  lines.push("q 0.72 0.18 0.20 rg 42 790 511 2 re f Q\\n");
  lines.push(text(42, 755, receipt.organizationName.slice(0, 70), 17, "F2"));
  lines.push(text(42, 735, "JUSTIFICATIF DE PAIEMENT", 8, "F1"));
  lines.push(text(430, 758, "REÇU", 20, "F2"));
  lines.push(text(430, 735, receipt.receiptNumber, 10, "F2"));
  lines.push("0.82 G 42 710 m 553 710 l S 0 G\\n");
  lines.push(text(42, 685, "DATE DU PAIEMENT", 8, "F2"));
  lines.push(text(42, 666, safeDate(receipt.issueDate), 11));
  lines.push(text(330, 685, "FACTURE ASSOCIÉE", 8, "F2"));
  lines.push(text(330, 666, receipt.documentNumber, 11));
  lines.push(text(42, 615, "REÇU DE", 8, "F2"));
  lines.push(text(42, 594, receipt.payerName.slice(0, 85), 13, "F2"));
  if (receipt.payerEmail) lines.push(text(42, 575, receipt.payerEmail.slice(0, 90), 9));
  if (receipt.payerPhone) lines.push(text(42, 559, receipt.payerPhone.slice(0, 65), 9));
  if (receipt.payerAddress) lines.push(text(42, 543, receipt.payerAddress.slice(0, 95), 9));
  lines.push("q 0.97 0.97 0.96 rg 42 450 511 58 re f Q\\n");
  lines.push(text(58, 486, "MONTANT EFFECTIVEMENT ENCAISSÉ", 8, "F2"));
  lines.push(text(58, 464, amount, 19, "F2"));
  lines.push(text(42, 415, "MODE DE PAIEMENT", 8, "F2"));
  lines.push(text(42, 397, methodLabels[receipt.paymentMethod] ?? receipt.paymentMethod, 10));
  lines.push(text(330, 415, "RÉFÉRENCE", 8, "F2"));
  lines.push(text(330, 397, (receipt.paymentReference ?? "Non renseignée").slice(0, 42), 10));
  lines.push(text(42, 365, "ENREGISTRÉ LE", 8, "F2"));
  lines.push(text(42, 347, safeDate(receipt.paymentRecordedAt, true), 10));
  lines.push(text(330, 365, "NUMÉRO DU REÇU", 8, "F2"));
  lines.push(text(330, 347, receipt.receiptNumber, 10));
  lines.push("0.82 G 42 315 m 553 315 l S 0 G\\n");
  lines.push(text(42, 290, "Ce reçu confirme uniquement l'encaissement du paiement indiqué.", 9));
  lines.push(text(42, 274, "Il ne remplace pas la facture et ne modifie aucun remboursement.", 9));
  lines.push(text(42, 80, receipt.organizationName.slice(0, 75), 8));
  lines.push(text(42, 64, \`Document historique · Émis le \${safeDate(receipt.issuedAt)}\`, 8));
  lines.push(text(520, 64, "PACTORA", 8, "F2"));

  const stream = lines.join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    \`<< /Length \${Buffer.byteLength(stream, "ascii")} >>\\nstream\\n\${stream}endstream\`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "binary"));
    pdf += \`\${index + 1} 0 obj\\n\${object}\\nendobj\\n\`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "binary");
  pdf += \`xref\\n0 \${objects.length + 1}\\n0000000000 65535 f \\n\`;
  for (const offset of offsets.slice(1)) pdf += \`\${String(offset).padStart(10, "0")} 00000 n \\n\`;
  pdf += \`trailer\\n<< /Size \${objects.length + 1} /Root 1 0 R >>\\nstartxref\\n\${xrefOffset}\\n%%EOF\\n\`;
  return new Uint8Array(Buffer.from(pdf, "binary"));
}
