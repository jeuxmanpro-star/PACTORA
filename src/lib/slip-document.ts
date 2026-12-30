import { z } from "zod";
import { currencyFractionDigits, formatMinorAmount, parseMinorAmount } from "./money";
import {
  getDocumentTemplate,
  getDocumentTemplates,
  type DocumentTemplate,
  type DocumentTemplateCategory,
} from "./document-template-catalog";

/**
 * Slips are the small issued papers of everyday trade: till tickets, payment and
 * deposit receipts, purchase vouchers, gift vouchers and discount coupons.
 * This module owns their model, validation, money arithmetic and a deterministic
 * layout expressed as drawing operations, so the on-screen preview and the PDF
 * are produced from exactly the same geometry.
 */

export const SLIP_MODEL_VERSION = 1;

export type SlipKindId =
  | "sales_receipt" | "payment_receipt" | "deposit_receipt"
  | "purchase_voucher" | "gift_voucher" | "discount_coupon";

export interface SlipKind {
  id: SlipKindId;
  label: string;
  description: string;
  category: DocumentTemplateCategory;
  title: string;
  prefix: string;
  defaultFormat: SlipFormatId;
  partyLabel: string;
}

export const slipKinds: SlipKind[] = [
  { id: "sales_receipt", label: "Ticket de caisse", description: "Vente au comptoir avec articles, remise, taxe, montant reçu et monnaie rendue.", category: "receipt", title: "TICKET DE CAISSE", prefix: "TC", defaultFormat: "thermal80", partyLabel: "Client" },
  { id: "payment_receipt", label: "Reçu de paiement", description: "Quittance d’une somme reçue, avec le montant en toutes lettres et le motif.", category: "receipt", title: "REÇU DE PAIEMENT", prefix: "RP", defaultFormat: "a5", partyLabel: "Reçu de" },
  { id: "deposit_receipt", label: "Reçu de dépôt", description: "Dépôt ou acompte, avec le total dû et le reste à payer.", category: "deposit_slip", title: "REÇU DE DÉPÔT", prefix: "RD", defaultFormat: "a5", partyLabel: "Déposant" },
  { id: "purchase_voucher", label: "Bon d’achat", description: "Bon d’une valeur donnée, avec code, validité et conditions d’utilisation.", category: "voucher", title: "BON D’ACHAT", prefix: "BA", defaultFormat: "third", partyLabel: "Bénéficiaire" },
  { id: "gift_voucher", label: "Bon cadeau", description: "Bon offert à une personne, avec un message, un code et une date limite.", category: "coupon", title: "BON CADEAU", prefix: "BC", defaultFormat: "third", partyLabel: "Pour" },
  { id: "discount_coupon", label: "Coupon de réduction", description: "Réduction en pourcentage ou en montant, à découper et à présenter en caisse.", category: "coupon", title: "COUPON DE RÉDUCTION", prefix: "CR", defaultFormat: "a6", partyLabel: "Offert à" },
];

/** Returns the next radio option for the WAI-ARIA single-select keyboard pattern. */
export function getNextSlipKindIndex(currentIndex: number, key: string): number | null {
  if (!Number.isInteger(currentIndex) || currentIndex < 0 || currentIndex >= slipKinds.length) return null;
  if (key === "Home") return 0;
  if (key === "End") return slipKinds.length - 1;
  if (key === "ArrowRight" || key === "ArrowDown") return (currentIndex + 1) % slipKinds.length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (currentIndex - 1 + slipKinds.length) % slipKinds.length;
  return null;
}

export type SlipFormatId = "thermal80" | "thermal58" | "a4" | "letter" | "a5" | "a6" | "third";

export interface SlipFormat {
  id: SlipFormatId;
  label: string;
  widthMm: number;
  /** null means a continuous roll: the height follows the content. */
  heightMm: number | null;
  marginMm: number;
  scale: number;
  thermal: boolean;
  printer: string;
  paper: string;
  tip: string;
}

export const slipFormats: SlipFormat[] = [
  { id: "thermal80", label: "Ticket thermique 80 mm", widthMm: 80, heightMm: null, marginMm: 4, scale: 0.84, thermal: true, printer: "Imprimante thermique de caisse 80 mm (USB, Bluetooth ou réseau).", paper: "Rouleau thermique de 80 mm, zone imprimée de 72 mm, longueur selon le contenu.", tip: "Impression en noir uniquement. Dans la fenêtre d’impression, choisissez le papier 80 mm, des marges nulles et l’échelle 100 %." },
  { id: "thermal58", label: "Ticket thermique 58 mm", widthMm: 58, heightMm: null, marginMm: 5, scale: 0.72, thermal: true, printer: "Petite imprimante thermique 58 mm, souvent portable ou Bluetooth.", paper: "Rouleau thermique de 58 mm, zone imprimée de 48 mm, longueur selon le contenu.", tip: "Impression en noir uniquement. Gardez des désignations courtes : la ligne contient environ 32 caractères." },
  { id: "a4", label: "A4 (210 × 297 mm)", widthMm: 210, heightMm: 297, marginMm: 17, scale: 1.15, thermal: false, printer: "Imprimante de bureau laser ou jet d’encre.", paper: "Feuille A4, 80 g ou plus.", tip: "Format le plus courant pour archiver ou envoyer par e-mail." },
  { id: "letter", label: "Lettre US (216 × 279 mm)", widthMm: 215.9, heightMm: 279.4, marginMm: 17, scale: 1.15, thermal: false, printer: "Imprimante de bureau laser ou jet d’encre.", paper: "Feuille Lettre US.", tip: "À utiliser pour les destinataires d’Amérique du Nord." },
  { id: "a5", label: "A5 (148 × 210 mm)", widthMm: 148, heightMm: 210, marginMm: 12, scale: 1, thermal: false, printer: "Imprimante de bureau laser ou jet d’encre, bac réglé sur A5.", paper: "Feuille A5 ou demi-A4, idéale pour un carnet de reçus.", tip: "Deux reçus A5 tiennent sur une feuille A4 coupée en deux." },
  { id: "a6", label: "A6 (105 × 148 mm)", widthMm: 105, heightMm: 148, marginMm: 8, scale: 0.82, thermal: false, printer: "Imprimante de bureau avec bac A6, ou imprimante photo 10 × 15.", paper: "Carte A6, papier épais de 160 g ou plus conseillé.", tip: "Bon format pour un coupon ou un petit reçu remis en main propre." },
  { id: "third", label: "Carte longue (99 × 210 mm)", widthMm: 99, heightMm: 210, marginMm: 8, scale: 0.82, thermal: false, printer: "Imprimante de bureau laser ou jet d’encre.", paper: "Tiers de feuille A4 : trois bons par feuille, à découper.", tip: "Se glisse dans une enveloppe longue ; papier de 160 g ou plus conseillé." },
];

export interface SlipImage { dataUrl: string; width: number; height: number }

export interface SlipStamp extends SlipImage {
  /** Centre of the stamp as a fraction of the last page (0 = left/top, 1 = right/bottom). */
  cx: number;
  cy: number;
  /** Width of the stamp as a fraction of the page width. */
  widthRatio: number;
  /** Clockwise rotation in degrees. */
  rotation: number;
  opacity: number;
}

export interface SlipLine { label: string; quantity: string; unitPrice: string }

export interface SlipOverrides {
  accent?: string;
  paper?: string;
  density?: DocumentTemplate["density"];
  header?: DocumentTemplate["header"];
  border?: DocumentTemplate["border"];
  typography?: DocumentTemplate["typography"];
}

export interface SlipDocument {
  version: number;
  kind: SlipKindId;
  format: SlipFormatId;
  templateId: string;
  overrides: SlipOverrides;
  title: string;
  currency: string;
  issuer: { name: string; tagline: string; address: string; phone: string; email: string; taxId: string };
  number: string;
  date: string;
  time: string;
  cashier: string;
  party: { name: string; phone: string };
  fromName: string;
  lines: SlipLine[];
  discount: string;
  taxRate: string;
  taxIncluded: boolean;
  paymentMethod: string;
  amountTendered: string;
  amount: string;
  totalDue: string;
  purpose: string;
  discountType: "percent" | "amount";
  discountValue: string;
  code: string;
  showBarcode: boolean;
  validFrom: string;
  validUntil: string;
  minimumPurchase: string;
  conditions: string;
  footer: string;
  showAmountInWords: boolean;
  showSignature: boolean;
  logo: SlipImage | null;
  stamp: SlipStamp | null;
}

export function getSlipKind(id: string): SlipKind {
  return slipKinds.find((kind) => kind.id === id) ?? slipKinds[0];
}

export function getSlipFormat(id: string): SlipFormat {
  return slipFormats.find((format) => format.id === id) ?? slipFormats[0];
}

export function getSlipTemplates(kind: SlipKindId): DocumentTemplate[] {
  return getDocumentTemplates(getSlipKind(kind).category);
}

export function suggestSlipNumber(kind: SlipKindId, date: string, time: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.replaceAll("-", "") : "00000000";
  const clock = /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5).replace(":", "") : "0000";
  return `${getSlipKind(kind).prefix}-${day}-${clock}`;
}

export function createSlipDocument(input: { kind: SlipKindId; issuerName: string; currency: string; date: string; time?: string }): SlipDocument {
  const kind = getSlipKind(input.kind);
  const time = input.time ?? "";
  return {
    version: SLIP_MODEL_VERSION,
    kind: kind.id,
    format: kind.defaultFormat,
    templateId: getDocumentTemplates(kind.category)[1].id,
    overrides: {},
    title: kind.title,
    currency: input.currency,
    issuer: { name: input.issuerName, tagline: "", address: "", phone: "", email: "", taxId: "" },
    number: suggestSlipNumber(kind.id, input.date, time),
    date: input.date,
    time,
    cashier: "",
    party: { name: "", phone: "" },
    fromName: "",
    lines: [{ label: "", quantity: "1", unitPrice: "" }],
    discount: "",
    taxRate: "",
    taxIncluded: true,
    paymentMethod: "Espèces",
    amountTendered: "",
    amount: "",
    totalDue: "",
    purpose: "",
    discountType: "percent",
    discountValue: "",
    code: "",
    showBarcode: true,
    validFrom: "",
    validUntil: "",
    minimumPurchase: "",
    conditions: "",
    footer: kind.id === "sales_receipt" ? "Merci de votre visite." : "",
    showAmountInWords: true,
    showSignature: kind.id === "payment_receipt" || kind.id === "deposit_receipt",
    logo: null,
    stamp: null,
  };
}

/** Switches the kind while keeping everything the user already typed. */
export function changeSlipKind(doc: SlipDocument, kindId: SlipKindId): SlipDocument {
  const previous = getSlipKind(doc.kind);
  const next = getSlipKind(kindId);
  const templateSlug = doc.templateId.slice(previous.category.length + 1);
  const templateId = `${next.category}-${templateSlug}`;
  return {
    ...doc,
    kind: next.id,
    format: next.defaultFormat,
    templateId: getDocumentTemplate(next.category, templateId) ? templateId : getDocumentTemplates(next.category)[1].id,
    title: doc.title === previous.title ? next.title : doc.title,
    number: doc.number === suggestSlipNumber(previous.id, doc.date, doc.time) ? suggestSlipNumber(next.id, doc.date, doc.time) : doc.number,
    showSignature: next.id === "payment_receipt" || next.id === "deposit_receipt",
  };
}

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
const shortText = z.string().max(160);
const imageSchema = z.object({
  dataUrl: z.string().max(2_800_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/),
  width: z.number().int().min(1).max(4096),
  height: z.number().int().min(1).max(4096),
});

const slipDocumentSchema = z.object({
  version: z.literal(SLIP_MODEL_VERSION),
  kind: z.enum(["sales_receipt", "payment_receipt", "deposit_receipt", "purchase_voucher", "gift_voucher", "discount_coupon"]),
  format: z.enum(["thermal80", "thermal58", "a4", "letter", "a5", "a6", "third"]),
  templateId: z.string().min(3).max(100),
  overrides: z.object({
    accent: hexColor.optional(),
    paper: hexColor.optional(),
    density: z.enum(["airy", "balanced", "compact"]).optional(),
    header: z.enum(["split", "centered", "band", "minimal"]).optional(),
    border: z.enum(["solid", "double", "dashed", "none"]).optional(),
    typography: z.enum(["modern", "editorial", "classic", "mono"]).optional(),
  }).strict(),
  title: z.string().max(60),
  currency: z.string().regex(/^[A-Z]{3}$/),
  issuer: z.object({ name: shortText, tagline: shortText, address: z.string().max(300), phone: z.string().max(60), email: z.string().max(160), taxId: shortText }).strict(),
  number: z.string().max(40),
  date: z.string().max(10),
  time: z.string().max(8),
  cashier: shortText,
  party: z.object({ name: shortText, phone: z.string().max(60) }).strict(),
  fromName: shortText,
  lines: z.array(z.object({ label: z.string().max(200), quantity: z.string().max(20), unitPrice: z.string().max(24) }).strict()).max(200),
  discount: z.string().max(24),
  taxRate: z.string().max(10),
  taxIncluded: z.boolean(),
  paymentMethod: z.string().max(60),
  amountTendered: z.string().max(24),
  amount: z.string().max(24),
  totalDue: z.string().max(24),
  purpose: z.string().max(600),
  discountType: z.enum(["percent", "amount"]),
  discountValue: z.string().max(24),
  code: z.string().max(40),
  showBarcode: z.boolean(),
  validFrom: z.string().max(10),
  validUntil: z.string().max(10),
  minimumPurchase: z.string().max(24),
  conditions: z.string().max(1200),
  footer: z.string().max(400),
  showAmountInWords: z.boolean(),
  showSignature: z.boolean(),
  logo: imageSchema.nullable(),
  stamp: imageSchema.extend({
    cx: z.number().min(0).max(1),
    cy: z.number().min(0).max(1),
    widthRatio: z.number().min(0.05).max(1),
    rotation: z.number().min(-180).max(180),
    opacity: z.number().min(0.1).max(1),
  }).nullable(),
}).strict();

/** Parses an exported model. Returns null when the content is not a valid slip. */
export function parseSlipDocument(value: unknown): SlipDocument | null {
  const parsed = slipDocumentSchema.safeParse(value);
  if (!parsed.success) return null;
  const doc = parsed.data as SlipDocument;
  try { currencyFractionDigits(doc.currency); } catch { return null; }
  return getDocumentTemplate(getSlipKind(doc.kind).category, doc.templateId) ? doc : null;
}

// ---------------------------------------------------------------------------
// Money

function roundDivide(numerator: bigint, denominator: bigint): bigint {
  return (2n * numerator + denominator) / (2n * denominator);
}

/** Amount typed in major units ("1 500", "12,50") to minor units; null when empty or invalid. */
export function parseSlipAmount(value: string, currency: string): bigint | null {
  const compact = value.replace(/[\s\u00A0\u202F]/g, "");
  if (!compact) return null;
  try { return parseMinorAmount(compact, currency); } catch { return null; }
}

/** Decimal with up to `decimals` digits to an integer scaled by 10^decimals. */
function parseScaled(value: string, decimals: number): bigint | null {
  const normalized = value.replace(/[\s\u00A0\u202F]/g, "").replace(",", ".");
  if (!new RegExp(`^\\d{1,9}(?:\\.\\d{1,${decimals}})?$`).test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}

export interface SlipTotals {
  lineTotals: Array<bigint | null>;
  subtotal: bigint;
  discount: bigint;
  /** Tax rate in thousandths of a percent (18 % = 18000). */
  taxRateMilli: bigint;
  tax: bigint;
  total: bigint;
  tendered: bigint | null;
  change: bigint | null;
  amount: bigint | null;
  totalDue: bigint | null;
  remaining: bigint | null;
  minimumPurchase: bigint | null;
}

export function computeSlipTotals(doc: SlipDocument): SlipTotals {
  const lineTotals = doc.lines.map((line) => {
    const quantity = parseScaled(line.quantity, 3);
    const unitPrice = parseSlipAmount(line.unitPrice, doc.currency);
    return quantity === null || unitPrice === null ? null : roundDivide(quantity * unitPrice, 1000n);
  });
  const subtotal = lineTotals.reduce<bigint>((sum, value) => sum + (value ?? 0n), 0n);
  const requestedDiscount = parseSlipAmount(doc.discount, doc.currency) ?? 0n;
  const discount = requestedDiscount > subtotal ? subtotal : requestedDiscount;
  const base = subtotal - discount;
  const parsedRate = parseScaled(doc.taxRate, 3) ?? 0n;
  const taxRateMilli = parsedRate > 100_000n ? 0n : parsedRate;
  const tax = doc.taxIncluded
    ? base - roundDivide(base * 100_000n, 100_000n + taxRateMilli)
    : roundDivide(base * taxRateMilli, 100_000n);
  const total = doc.taxIncluded ? base : base + tax;
  const tendered = parseSlipAmount(doc.amountTendered, doc.currency);
  const amount = parseSlipAmount(doc.amount, doc.currency);
  const totalDue = parseSlipAmount(doc.totalDue, doc.currency);
  return {
    lineTotals, subtotal, discount, taxRateMilli, tax, total, tendered,
    change: tendered !== null && tendered >= total ? tendered - total : null,
    amount, totalDue,
    remaining: amount !== null && totalDue !== null && totalDue >= amount ? totalDue - amount : null,
    minimumPurchase: parseSlipAmount(doc.minimumPurchase, doc.currency),
  };
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function formatSlipDate(value: string): string {
  return isIsoDate(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : "";
}

/** Human-readable problems that prevent issuing the slip. An empty list means it can be issued. */
export function validateSlip(doc: SlipDocument): string[] {
  const errors: string[] = [];
  const totals = computeSlipTotals(doc);
  if (!doc.issuer.name.trim()) errors.push("Indiquez le nom de l’émetteur.");
  if (!doc.number.trim()) errors.push("Indiquez le numéro du document.");
  if (!isIsoDate(doc.date)) errors.push("Indiquez une date valide.");
  if (doc.kind === "sales_receipt") {
    const filled = doc.lines.filter((line) => line.label.trim() || line.unitPrice.trim());
    if (filled.length === 0) errors.push("Ajoutez au moins un article.");
    doc.lines.forEach((line, index) => {
      if (!line.label.trim() && !line.unitPrice.trim()) return;
      if (!line.label.trim()) errors.push(`Article ${index + 1} : indiquez la désignation.`);
      const quantity = parseScaled(line.quantity, 3);
      if (quantity === null || quantity === 0n) errors.push(`Article ${index + 1} : la quantité doit être un nombre supérieur à zéro.`);
      if (parseSlipAmount(line.unitPrice, doc.currency) === null) errors.push(`Article ${index + 1} : le prix unitaire n’est pas valide.`);
    });
    const discount = doc.discount.trim() ? parseSlipAmount(doc.discount, doc.currency) : 0n;
    if (discount === null) errors.push("La remise n’est pas un montant valide.");
    else if (discount > totals.subtotal) errors.push("La remise dépasse le sous-total.");
    if (doc.taxRate.trim()) {
      const rate = parseScaled(doc.taxRate, 3);
      if (rate === null || rate > 100_000n) errors.push("Le taux de taxe doit être compris entre 0 et 100.");
    }
    if (doc.amountTendered.trim()) {
      if (totals.tendered === null) errors.push("Le montant reçu n’est pas valide.");
      else if (totals.tendered < totals.total) errors.push("Le montant reçu est inférieur au total à payer.");
    }
  }
  if (["payment_receipt", "deposit_receipt", "purchase_voucher", "gift_voucher"].includes(doc.kind)) {
    if (totals.amount === null || totals.amount <= 0n) errors.push("Indiquez un montant supérieur à zéro.");
  }
  if (doc.kind === "deposit_receipt" && doc.totalDue.trim()) {
    if (totals.totalDue === null) errors.push("Le montant total dû n’est pas valide.");
    else if (totals.amount !== null && totals.totalDue < totals.amount) errors.push("Le dépôt dépasse le montant total dû.");
  }
  if (doc.kind === "discount_coupon") {
    if (doc.discountType === "percent") {
      const percent = parseScaled(doc.discountValue, 2);
      if (percent === null || percent <= 0n || percent > 10_000n) errors.push("La réduction doit être un pourcentage entre 0 et 100.");
    } else {
      const value = parseSlipAmount(doc.discountValue, doc.currency);
      if (value === null || value <= 0n) errors.push("Indiquez un montant de réduction supérieur à zéro.");
    }
  }
  if (["purchase_voucher", "gift_voucher", "discount_coupon"].includes(doc.kind)) {
    if (doc.validFrom && !isIsoDate(doc.validFrom)) errors.push("La date de début de validité n’est pas valide.");
    if (doc.validUntil && !isIsoDate(doc.validUntil)) errors.push("La date de fin de validité n’est pas valide.");
    if (isIsoDate(doc.validFrom) && isIsoDate(doc.validUntil) && doc.validFrom > doc.validUntil) errors.push("La fin de validité précède le début.");
    if (doc.minimumPurchase.trim() && totals.minimumPurchase === null) errors.push("L’achat minimum n’est pas un montant valide.");
    if (doc.showBarcode && doc.code.trim() && encodeCode39(doc.code) === null) {
      errors.push("Le code-barres accepte les lettres sans accent, les chiffres, l’espace et - . $ / + %. Modifiez le code ou masquez le code-barres.");
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Amount in words (French)

const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const TENS = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

function below100(n: number): string {
  if (n < 17) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  if (tens === 7 || tens === 9) return tens === 7 && unit === 1 ? "soixante et onze" : `${TENS[tens]}-${below100(10 + unit)}`;
  if (unit === 0) return tens === 8 ? "quatre-vingts" : TENS[tens];
  if (unit === 1 && tens !== 8) return `${TENS[tens]} et un`;
  return `${TENS[tens]}-${UNITS[unit]}`;
}

function below1000(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds === 0) return below100(rest);
  const head = hundreds === 1 ? "cent" : `${UNITS[hundreds]} cent${rest === 0 ? "s" : ""}`;
  return rest === 0 ? head : `${head} ${below100(rest)}`;
}

/** Cardinal number in French for 0 ≤ n < 10^12; larger values fall back to digits. */
export function frenchNumberWords(value: bigint): string {
  if (value < 0n) return `moins ${frenchNumberWords(-value)}`;
  if (value >= 1_000_000_000_000n) return value.toString();
  const n = Number(value);
  if (n === 0) return UNITS[0];
  const billions = Math.floor(n / 1e9);
  const millions = Math.floor(n / 1e6) % 1000;
  const thousands = Math.floor(n / 1e3) % 1000;
  const units = n % 1000;
  const parts: string[] = [];
  if (billions) parts.push(`${below1000(billions)} milliard${billions > 1 ? "s" : ""}`);
  if (millions) parts.push(`${below1000(millions)} million${millions > 1 ? "s" : ""}`);
  // "vingt" and "cent" stay singular in front of "mille".
  if (thousands) parts.push(thousands === 1 ? "mille" : `${below1000(thousands).replace(/(quatre-vingt|cent)s$/, "$1")} mille`);
  if (units) parts.push(below1000(units));
  return parts.join(" ");
}

const currencyWords: Record<string, { one: string; many: string; centOne: string; centMany: string }> = {
  XOF: { one: "franc CFA", many: "francs CFA", centOne: "centime", centMany: "centimes" },
  XAF: { one: "franc CFA", many: "francs CFA", centOne: "centime", centMany: "centimes" },
  EUR: { one: "euro", many: "euros", centOne: "centime", centMany: "centimes" },
  USD: { one: "dollar américain", many: "dollars américains", centOne: "cent", centMany: "cents" },
  CAD: { one: "dollar canadien", many: "dollars canadiens", centOne: "cent", centMany: "cents" },
  GBP: { one: "livre sterling", many: "livres sterling", centOne: "penny", centMany: "pence" },
  CHF: { one: "franc suisse", many: "francs suisses", centOne: "centime", centMany: "centimes" },
};

export function amountInWords(amountMinor: bigint, currency: string): string {
  const digits = currencyFractionDigits(currency);
  const divisor = 10n ** BigInt(digits);
  const whole = amountMinor / divisor;
  const fraction = amountMinor % divisor;
  const words = currencyWords[currency] ?? { one: currency, many: currency, centOne: "centième", centMany: "centièmes" };
  // "un million de francs": round millions take "de" before the currency name.
  const link = whole > 0n && whole % 1_000_000n === 0n ? "de " : "";
  let text = `${frenchNumberWords(whole)} ${link}${whole > 1n ? words.many : words.one}`;
  if (fraction > 0n) text += ` et ${frenchNumberWords(fraction)} ${fraction > 1n ? words.centMany : words.centOne}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Code 39 barcode

const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn",
  "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", B: "nnwnnwnnw",
  C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn", G: "nnnnnwwnw", H: "wnnnnwwnn",
  I: "nnwnnwwnn", J: "nnnnwwwnn", K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww",
  O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn", S: "nnwnnnwwn", T: "nnnnwnwwn",
  U: "wwnnnnnnw", V: "nwwnnnnnw", W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn",
  "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "*": "nwnnwnwnn", $: "nwnwnwnnn", "/": "nwnwnnnwn",
  "+": "nwnnnwnwn", "%": "nnnwnwnwn",
};

export interface Code39Barcode { bars: Array<{ x: number; w: number }>; width: number }

/** Bars in module units (narrow = 1, wide = 3). Null when the text cannot be encoded. */
export function encodeCode39(text: string): Code39Barcode | null {
  const value = text.trim().toUpperCase();
  if (!value || value.length > 40 || value.includes("*") || [...value].some((char) => !CODE39[char])) return null;
  const bars: Code39Barcode["bars"] = [];
  let x = 0;
  for (const char of `*${value}*`) {
    [...CODE39[char]].forEach((element, index) => {
      const w = element === "w" ? 3 : 1;
      if (index % 2 === 0) bars.push({ x, w });
      x += w;
    });
    x += 1;
  }
  return { bars, width: x - 1 };
}

// ---------------------------------------------------------------------------
// Layout

export type SlipFontKey = "sans" | "sansBold" | "serif" | "serifBold" | "mono" | "monoBold";
export type SlipMeasure = (text: string, font: SlipFontKey, size: number) => number;

export type SlipOp =
  | { type: "text"; x: number; y: number; text: string; size: number; font: SlipFontKey; color: string }
  | { type: "rect"; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; strokeWidth?: number; dash?: number[] }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash?: number[] }
  | { type: "image"; role: "logo" | "stamp"; x: number; y: number; w: number; h: number; src: string; rotation: number; opacity: number };

export interface SlipPage { width: number; height: number; ops: SlipOp[] }

export interface SlipStyle {
  accent: string;
  muted: string;
  ink: string;
  paper: string;
  onAccent: string;
  density: DocumentTemplate["density"];
  header: DocumentTemplate["header"];
  border: DocumentTemplate["border"];
  typography: DocumentTemplate["typography"];
  templateName: string;
}

export interface SlipLayout { pages: SlipPage[]; style: SlipStyle; totals: SlipTotals }

const CP1252_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/** Keeps only characters the standard PDF fonts can draw, so preview and PDF never diverge. */
export function toPrintableText(value: string): string {
  return value
    .replace(/[\u00A0\u202F\u2007\u2009\t\r]/g, " ")
    .replace(/[^\x20-\x7E\xA1-\xFF\n]/gu, (char) => (CP1252_EXTRA.includes(char) ? char : "?"));
}

function luminance(hex: string): number {
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function resolveSlipStyle(doc: SlipDocument): SlipStyle {
  const category = getSlipKind(doc.kind).category;
  const template = getDocumentTemplate(category, doc.templateId) ?? getDocumentTemplates(category)[0];
  const thermal = getSlipFormat(doc.format).thermal;
  const accent = thermal ? "#000000" : doc.overrides.accent ?? template.accent;
  return {
    accent,
    muted: thermal ? "#333333" : template.muted,
    ink: thermal ? "#000000" : "#1F2328",
    paper: thermal ? "#FFFFFF" : doc.overrides.paper ?? template.paper,
    onAccent: luminance(accent) > 0.6 ? "#111111" : "#FFFFFF",
    density: doc.overrides.density ?? template.density,
    header: doc.overrides.header ?? template.header,
    border: doc.overrides.border ?? template.border,
    typography: doc.overrides.typography ?? template.typography,
    templateName: template.name,
  };
}

export function wrapSlipText(value: string, font: SlipFontKey, size: number, maxWidth: number, measure: SlipMeasure): string[] {
  const lines: string[] = [];
  for (const paragraph of toPrintableText(value).split("\n")) {
    let line = "";
    for (let word of paragraph.split(" ").filter(Boolean)) {
      // A single word wider than the column is cut so it can never overflow the paper.
      while (measure(word, font, size) > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && measure(word.slice(0, cut), font, size) > maxWidth) cut -= 1;
        if (line) { lines.push(line); line = ""; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (line && measure(candidate, font, size) > maxWidth) { lines.push(line); line = word; } else line = candidate;
    }
    if (line) lines.push(line);
  }
  return lines;
}

interface Block { ops: SlipOp[]; h: number }
interface TextOptions { x?: number; w?: number; align?: "left" | "center" | "right"; size?: number; bold?: boolean; color?: string; font?: SlipFontKey }

const mmToPt = (mm: number) => (mm * 72) / 25.4;

function shiftOp(op: SlipOp, dy: number): SlipOp {
  return op.type === "line" ? { ...op, y1: op.y1 + dy, y2: op.y2 + dy } : { ...op, y: op.y + dy };
}

export function layoutSlip(doc: SlipDocument, measure: SlipMeasure): SlipLayout {
  const kind = getSlipKind(doc.kind);
  const format = getSlipFormat(doc.format);
  const style = resolveSlipStyle(doc);
  const totals = computeSlipTotals(doc);
  const W = mmToPt(format.widthMm);
  const M = mmToPt(format.marginMm);
  const cw = W - 2 * M;
  const x0 = M;
  const s = format.scale;
  const narrow = cw < 260;
  const gap = 7 * s * { airy: 1.35, balanced: 1, compact: 0.7 }[style.density];
  const family = style.typography === "mono" ? "mono" : style.typography === "modern" ? "sans" : "serif";
  const F = family as SlipFontKey;
  const B = `${family}Bold` as SlipFontKey;
  const size = { small: 7.6 * s, body: 9.2 * s, name: (style.header === "minimal" ? 11.5 : 14.5) * s, title: 12.5 * s, big: 22 * s, huge: 34 * s };
  const blocks: Block[] = [];
  const begin = (): Block => ({ ops: [], h: 0 });
  const end = (block: Block) => { if (block.h > 0) blocks.push(block); };
  const merge = (target: Block, source: Block, dy: number) => { for (const op of source.ops) target.ops.push(shiftOp(op, dy)); };
  const money = (minor: bigint) => toPrintableText(formatMinorAmount(minor, doc.currency));
  const bareMoney = (minor: bigint) => money(minor).replace(` ${doc.currency}`, "");

  function text(block: Block, value: string, options: TextOptions = {}) {
    const fontSize = options.size ?? size.body;
    const font = options.font ?? (options.bold ? B : F);
    const x = options.x ?? x0;
    const w = options.w ?? cw;
    for (const line of wrapSlipText(value, font, fontSize, w, measure)) {
      const lineWidth = measure(line, font, fontSize);
      const tx = options.align === "center" ? x + (w - lineWidth) / 2 : options.align === "right" ? x + w - lineWidth : x;
      block.ops.push({ type: "text", x: tx, y: block.h + fontSize * 0.95, text: line, size: fontSize, font, color: options.color ?? style.ink });
      block.h += fontSize * 1.32;
    }
  }

  function row(block: Block, left: string, right: string, options: TextOptions & { leftColor?: string } = {}) {
    const fontSize = options.size ?? size.body;
    const font = options.bold ? B : F;
    const x = options.x ?? x0;
    const w = options.w ?? cw;
    const value = toPrintableText(right);
    const valueWidth = measure(value, font, fontSize);
    if (valueWidth > w * 0.62) {
      text(block, left, { x, w, size: fontSize, bold: options.bold, color: options.leftColor ?? options.color });
      text(block, value, { x, w, size: fontSize, bold: options.bold, color: options.color, align: "right" });
      return;
    }
    const start = block.h;
    block.ops.push({ type: "text", x: x + w - valueWidth, y: start + fontSize * 0.95, text: value, size: fontSize, font, color: options.color ?? style.ink });
    text(block, left, { x, w: w - valueWidth - 6 * s, size: fontSize, bold: options.bold, color: options.leftColor ?? options.color });
    if (block.h === start) block.h += fontSize * 1.32;
  }

  function rule(block: Block, options: { strong?: boolean; force?: boolean } = {}) {
    block.h += gap * 0.55;
    if (style.border !== "none" || options.force) {
      const color = options.strong ? style.accent : style.muted;
      const width = (options.strong ? 1.1 : 0.6) * s;
      const dash = style.border === "dashed" ? [3 * s, 2 * s] : undefined;
      block.ops.push({ type: "line", x1: x0, y1: block.h, x2: x0 + cw, y2: block.h, color, width, dash });
      if (style.border === "double") {
        block.h += 2 * s;
        block.ops.push({ type: "line", x1: x0, y1: block.h, x2: x0 + cw, y2: block.h, color, width });
      }
    }
    block.h += gap * 0.7;
  }

  function paragraph(block: Block, label: string, value: string) {
    if (!value.trim()) return;
    text(block, label.toUpperCase(), { size: size.small, color: style.muted });
    text(block, value);
    block.h += gap * 0.5;
  }

  function amountBox(label: string, value: string, fontSize: number) {
    const block = begin();
    block.h += gap * 0.4;
    text(block, label, { size: size.small, color: style.muted, align: "center" });
    block.h += 2 * s;
    const boxWidth = narrow ? cw : cw * 0.72;
    const boxX = x0 + (cw - boxWidth) / 2;
    const pad = 8 * s;
    const inner = begin();
    text(inner, value, { x: boxX + pad, w: boxWidth - 2 * pad, size: fontSize, bold: true, color: style.header === "band" ? style.onAccent : style.accent, align: "center" });
    const boxHeight = inner.h + pad * 1.4;
    const dash = style.border === "dashed" ? [4 * s, 3 * s] : undefined;
    if (style.header === "band") block.ops.push({ type: "rect", x: boxX, y: block.h, w: boxWidth, h: boxHeight, fill: style.accent });
    else {
      block.ops.push({ type: "rect", x: boxX, y: block.h, w: boxWidth, h: boxHeight, stroke: style.accent, strokeWidth: 1.2 * s, dash });
      if (style.border === "double") block.ops.push({ type: "rect", x: boxX + 2.4 * s, y: block.h + 2.4 * s, w: boxWidth - 4.8 * s, h: boxHeight - 4.8 * s, stroke: style.accent, strokeWidth: 0.5 * s });
    }
    merge(block, inner, block.h + pad * 0.7);
    block.h += boxHeight + gap;
    end(block);
  }

  function amountWords(minor: bigint | null) {
    if (!doc.showAmountInWords || minor === null || minor <= 0n) return;
    const block = begin();
    text(block, `Arrêté à la somme de : ${amountInWords(minor, doc.currency)}.`, { align: narrow ? "left" : "center" });
    block.h += gap * 0.6;
    end(block);
  }

  function codeBlock() {
    const code = doc.code.trim();
    if (!code) return;
    const block = begin();
    block.h += gap * 0.3;
    text(block, "CODE", { size: size.small, color: style.muted, align: "center" });
    text(block, code, { size: 15 * s, font: "monoBold", align: "center" });
    const barcode = doc.showBarcode ? encodeCode39(code) : null;
    if (barcode) {
      const unit = Math.min(1.25 * s, cw / barcode.width);
      // Below roughly a quarter of a millimetre per module a scanner cannot read the bars.
      if (unit >= 0.62) {
        const left = x0 + (cw - barcode.width * unit) / 2;
        block.h += 3 * s;
        for (const bar of barcode.bars) block.ops.push({ type: "rect", x: left + bar.x * unit, y: block.h, w: bar.w * unit, h: 30 * s, fill: "#000000" });
        block.h += 30 * s;
      }
    }
    block.h += gap * 0.8;
    end(block);
  }

  function validityAndTerms() {
    const block = begin();
    const from = formatSlipDate(doc.validFrom);
    const until = formatSlipDate(doc.validUntil);
    const validity = from && until ? `Valable du ${from} au ${until}` : until ? `Valable jusqu’au ${until}` : from ? `Valable à partir du ${from}` : "";
    if (validity) { text(block, validity, { bold: true, align: "center" }); block.h += gap * 0.4; }
    if (totals.minimumPurchase !== null && totals.minimumPurchase > 0n) { text(block, `Achat minimum : ${money(totals.minimumPurchase)}`, { align: "center" }); block.h += gap * 0.4; }
    end(block);
    const terms = begin();
    if (doc.conditions.trim()) {
      text(terms, "CONDITIONS", { size: size.small, color: style.muted });
      text(terms, doc.conditions, { size: size.small });
      terms.h += gap * 0.5;
    }
    end(terms);
  }

  // --- Header -------------------------------------------------------------
  const split = !narrow && style.header === "split";
  const align: "left" | "center" = narrow || style.header === "centered" || style.header === "band" ? "center" : "left";
  const issuerWidth = split ? cw * 0.58 : cw;
  const header = begin();
  if (doc.logo) {
    const ratio = Math.min((44 * s) / doc.logo.height, (issuerWidth * 0.6) / doc.logo.width);
    const w = doc.logo.width * ratio;
    const h = doc.logo.height * ratio;
    header.ops.push({ type: "image", role: "logo", x: align === "center" ? x0 + (cw - w) / 2 : x0, y: header.h, w, h, src: doc.logo.dataUrl, rotation: 0, opacity: 1 });
    header.h += h + gap * 0.6;
  }
  if (style.header === "band") {
    const pad = 7 * s;
    const inner = begin();
    text(inner, doc.issuer.name, { x: x0 + pad, w: cw - 2 * pad, size: size.name, bold: true, color: style.onAccent, align: "center" });
    text(inner, doc.issuer.tagline, { x: x0 + pad, w: cw - 2 * pad, size: size.small, color: style.onAccent, align: "center" });
    if (inner.h > 0) {
      header.ops.push({ type: "rect", x: x0, y: header.h, w: cw, h: inner.h + 2 * pad, fill: style.accent });
      merge(header, inner, header.h + pad);
      header.h += inner.h + 2 * pad + gap * 0.6;
    }
  } else {
    text(header, doc.issuer.name, { w: issuerWidth, size: size.name, bold: true, align, color: style.header === "minimal" ? style.ink : style.accent });
    text(header, doc.issuer.tagline, { w: issuerWidth, size: size.small, align, color: style.muted });
  }
  const contact = [doc.issuer.address, doc.issuer.phone.trim() ? `Tél. : ${doc.issuer.phone}` : "", doc.issuer.email, doc.issuer.taxId];
  for (const line of contact) text(header, line, { w: issuerWidth, size: size.small, align, color: style.muted });
  const dateText = [formatSlipDate(doc.date), doc.time].filter(Boolean).join(" ");
  if (split) {
    const right = begin();
    const options = { x: x0 + issuerWidth, w: cw - issuerWidth, align: "right" as const };
    text(right, doc.title, { ...options, size: size.title * 1.15, bold: true, color: style.accent });
    text(right, doc.number.trim() ? `N° ${doc.number}` : "", { ...options, bold: true });
    text(right, dateText, { ...options, size: size.small, color: style.muted });
    merge(header, right, 0);
    header.h = Math.max(header.h, right.h);
  }
  end(header);

  if (!split) {
    const title = begin();
    rule(title, { strong: true });
    text(title, doc.title, { size: size.title, bold: true, color: style.accent, align });
    end(title);
  }

  // --- Reference lines ----------------------------------------------------
  const pairs: Array<[string, string]> = [];
  if (!split) pairs.push(["N°", doc.number], ["Date", dateText]);
  pairs.push([kind.partyLabel, doc.party.name], ["Téléphone", doc.party.phone]);
  if (doc.kind === "gift_voucher") pairs.push(["De la part de", doc.fromName]);
  pairs.push([doc.kind === "sales_receipt" ? "Caissier" : doc.kind === "payment_receipt" ? "Encaissé par" : doc.kind === "deposit_receipt" ? "Reçu par" : "Émis par", doc.cashier]);
  const filledPairs = pairs.filter(([, value]) => value.trim());
  const meta = begin();
  rule(meta);
  if (narrow) for (const [label, value] of filledPairs) row(meta, label, value, { leftColor: style.muted });
  else {
    const column = cw / 2 - 6 * s;
    for (let index = 0; index < filledPairs.length; index += 2) {
      const cells = [filledPairs[index], filledPairs[index + 1]].map((pair, cell) => {
        const inner = begin();
        if (pair) text(inner, `${pair[0]} : ${pair[1]}`, { x: x0 + cell * (cw / 2 + 6 * s), w: column });
        return inner;
      });
      for (const cell of cells) merge(meta, cell, meta.h);
      meta.h += Math.max(cells[0].h, cells[1].h);
    }
  }
  if (filledPairs.length > 0) end(meta);

  // --- Body ---------------------------------------------------------------
  if (doc.kind === "sales_receipt") {
    const totalWidth = 84 * s;
    const priceWidth = 76 * s;
    const quantityWidth = 40 * s;
    const labelWidth = cw - totalWidth - priceWidth - quantityWidth - 6 * s;
    const rightAt = (block: Block, value: string, rightEdge: number, y: number, color: string, bold = false) => {
      const font = bold ? B : F;
      block.ops.push({ type: "text", x: rightEdge - measure(value, font, size.body), y: y + size.body * 0.95, text: value, size: size.body, font, color });
    };
    const head = begin();
    rule(head);
    if (!narrow) {
      const banded = style.header === "band";
      const color = banded ? style.onAccent : style.muted;
      const pad = banded ? 3 * s : 0;
      if (banded) head.ops.push({ type: "rect", x: x0, y: head.h, w: cw, h: size.body * 1.32 + 2 * pad, fill: style.accent });
      head.h += pad;
      head.ops.push({ type: "text", x: x0 + (banded ? 4 * s : 0), y: head.h + size.body * 0.95, text: "Désignation", size: size.body, font: B, color });
      rightAt(head, "Qté", x0 + labelWidth + 6 * s + quantityWidth, head.h, color, true);
      rightAt(head, "Prix unitaire", x0 + cw - totalWidth, head.h, color, true);
      rightAt(head, "Total", x0 + cw - (banded ? 4 * s : 0), head.h, color, true);
      head.h += size.body * 1.32 + pad;
      if (!banded) rule(head, { force: true });
      else head.h += gap * 0.5;
    }
    end(head);
    let articleCount = 0;
    doc.lines.forEach((line, index) => {
      if (!line.label.trim() && !line.unitPrice.trim()) return;
      articleCount += 1;
      const item = begin();
      const quantity = toPrintableText(line.quantity.trim().replace(".", ",")) || "1";
      const unit = parseSlipAmount(line.unitPrice, doc.currency);
      const total = totals.lineTotals[index];
      if (narrow) {
        text(item, line.label || "Article");
        row(item, `${quantity} x ${unit === null ? "—" : bareMoney(unit)}`, total === null ? "—" : bareMoney(total), { leftColor: style.muted });
      } else {
        const start = item.h;
        rightAt(item, quantity, x0 + labelWidth + 6 * s + quantityWidth, start, style.ink);
        rightAt(item, unit === null ? "—" : bareMoney(unit), x0 + cw - totalWidth, start, style.ink);
        rightAt(item, total === null ? "—" : bareMoney(total), x0 + cw, start, style.ink);
        text(item, line.label || "Article", { w: labelWidth });
        if (item.h === start) item.h += size.body * 1.32;
      }
      item.h += gap * 0.35;
      end(item);
    });

    const sums = begin();
    rule(sums);
    const sx = narrow ? x0 : x0 + cw * 0.42;
    const sw = narrow ? cw : cw * 0.58;
    text(sums, `${articleCount} article${articleCount > 1 ? "s" : ""}`, { x: sx, w: sw, size: size.small, color: style.muted });
    if (totals.discount > 0n || totals.tax > 0n) row(sums, "Sous-total", money(totals.subtotal), { x: sx, w: sw });
    if (totals.discount > 0n) row(sums, "Remise", `- ${money(totals.discount)}`, { x: sx, w: sw });
    if (totals.tax > 0n) {
      const rate = (Number(totals.taxRateMilli) / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
      row(sums, toPrintableText(`Taxe ${rate} %${doc.taxIncluded ? " (incluse)" : ""}`), money(totals.tax), { x: sx, w: sw });
    }
    sums.h += gap * 0.4;
    const totalSize = size.body * 1.4;
    if (style.header === "band") {
      const pad = 4 * s;
      const inner = begin();
      row(inner, "TOTAL", money(totals.total), { x: sx + pad, w: sw - 2 * pad, size: totalSize, bold: true, color: style.onAccent });
      sums.ops.push({ type: "rect", x: sx, y: sums.h, w: sw, h: inner.h + 2 * pad, fill: style.accent });
      merge(sums, inner, sums.h + pad);
      sums.h += inner.h + 2 * pad;
    } else row(sums, "TOTAL", money(totals.total), { x: sx, w: sw, size: totalSize, bold: true, color: style.accent });
    sums.h += gap * 0.5;
    if (doc.paymentMethod.trim()) row(sums, "Mode de paiement", doc.paymentMethod, { x: sx, w: sw });
    if (totals.tendered !== null) row(sums, "Montant reçu", money(totals.tendered), { x: sx, w: sw });
    if (totals.change !== null) row(sums, "Monnaie rendue", money(totals.change), { x: sx, w: sw, bold: true });
    end(sums);
    const note = begin();
    if (doc.purpose.trim()) { note.h += gap * 0.5; paragraph(note, "Note", doc.purpose); }
    end(note);
  } else if (doc.kind === "payment_receipt" || doc.kind === "deposit_receipt") {
    const deposit = doc.kind === "deposit_receipt";
    amountBox(deposit ? "MONTANT DÉPOSÉ" : "MONTANT REÇU", totals.amount === null ? "—" : money(totals.amount), size.big);
    amountWords(totals.amount);
    const details = begin();
    paragraph(details, "Motif", doc.purpose);
    if (doc.paymentMethod.trim()) row(details, "Mode de paiement", doc.paymentMethod, { leftColor: style.muted });
    if (deposit && totals.totalDue !== null) {
      details.h += gap * 0.4;
      row(details, "Montant total dû", money(totals.totalDue), { leftColor: style.muted });
      if (totals.amount !== null) row(details, "Dépôt versé", money(totals.amount), { leftColor: style.muted });
      if (totals.remaining !== null) row(details, "Reste à payer", money(totals.remaining), { bold: true, color: style.accent });
    }
    end(details);
  } else {
    if (doc.kind === "discount_coupon") {
      const percent = parseScaled(doc.discountValue, 2);
      const fixed = parseSlipAmount(doc.discountValue, doc.currency);
      const value = doc.discountType === "percent"
        ? (percent === null ? "—" : toPrintableText(`- ${(Number(percent) / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} %`))
        : (fixed === null ? "—" : `- ${money(fixed)}`);
      amountBox("RÉDUCTION", value, doc.discountType === "percent" ? size.huge : size.big);
    } else {
      amountBox(doc.kind === "gift_voucher" ? "VALEUR" : "VALEUR DU BON", totals.amount === null ? "—" : money(totals.amount), size.big);
      if (doc.kind === "purchase_voucher") amountWords(totals.amount);
    }
    const message = begin();
    if (doc.purpose.trim()) {
      text(message, doc.kind === "gift_voucher" ? `« ${doc.purpose.trim()} »` : doc.purpose, { align: "center", bold: doc.kind === "discount_coupon" });
      message.h += gap * 0.6;
    }
    end(message);
    codeBlock();
    validityAndTerms();
  }

  if (doc.showSignature) {
    const signature = begin();
    signature.h += gap;
    const lineY = 40 * s;
    const draw = (label: string, x: number, w: number) => {
      const inner = begin();
      text(inner, label, { x, w, size: size.small, color: style.muted });
      merge(signature, inner, signature.h);
      signature.ops.push({ type: "line", x1: x, y1: signature.h + lineY, x2: x + w, y2: signature.h + lineY, color: style.muted, width: 0.6 * s, dash: [2 * s, 2 * s] });
    };
    if (narrow) draw("Cachet et signature", x0, cw);
    else {
      draw(doc.kind === "deposit_receipt" ? "Signature du déposant" : "Signature du client", x0, cw * 0.42);
      draw("Cachet et signature", x0 + cw * 0.58, cw * 0.42);
    }
    signature.h += lineY + gap * 0.5;
    end(signature);
  }

  if (doc.footer.trim()) {
    const footer = begin();
    rule(footer);
    text(footer, doc.footer, { size: size.small, color: style.muted, align: "center" });
    end(footer);
  }

  // --- Pagination ---------------------------------------------------------
  const pages: SlipPage[] = [];
  const contentHeight = blocks.reduce((sum, block) => sum + block.h, 0);
  const pageHeight = format.heightMm === null ? Math.max(contentHeight + 2 * M, mmToPt(30)) : mmToPt(format.heightMm);
  const newPage = (): SlipPage => {
    const page: SlipPage = { width: W, height: pageHeight, ops: [] };
    if (style.paper.toUpperCase() !== "#FFFFFF") page.ops.push({ type: "rect", x: 0, y: 0, w: W, h: pageHeight, fill: style.paper });
    if (!format.thermal) {
      const inset = M * 0.45;
      const coupon = doc.kind === "discount_coupon";
      const border = coupon ? "dashed" : style.border;
      const frame = (offset: number, width: number, dash?: number[]) => page.ops.push({ type: "rect", x: offset, y: offset, w: W - 2 * offset, h: pageHeight - 2 * offset, stroke: style.accent, strokeWidth: width, dash });
      if (border === "solid") frame(inset, 0.8 * s);
      if (border === "dashed") frame(inset, 0.9 * s, [5 * s, 3 * s]);
      if (border === "double") { frame(inset, 1 * s); frame(inset + 2.6 * s, 0.4 * s); }
    }
    pages.push(page);
    return page;
  };
  let page = newPage();
  let y = M;
  for (const block of blocks) {
    if (format.heightMm !== null && y + block.h > pageHeight - M && y > M) { page = newPage(); y = M; }
    for (const op of block.ops) page.ops.push(shiftOp(op, y));
    y += block.h;
  }
  if (doc.stamp) {
    const w = doc.stamp.widthRatio * W;
    const h = (w * doc.stamp.height) / doc.stamp.width;
    page.ops.push({ type: "image", role: "stamp", x: doc.stamp.cx * W - w / 2, y: doc.stamp.cy * page.height - h / 2, w, h, src: doc.stamp.dataUrl, rotation: doc.stamp.rotation, opacity: doc.stamp.opacity });
  }
  return { pages, style, totals };
}
