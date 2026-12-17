import { z } from "zod";

export const documentKinds = [
  "invoice", "quote", "proforma", "credit_note", "receipt", "purchase_order",
  "delivery_note", "contract", "account_statement", "payment_reminder",
  "expense_voucher", "goods_receipt", "service_report", "certificate", "letter", "report",
] as const;
export type DocumentKind = typeof documentKinds[number];

export const documentKindMeta: Record<DocumentKind, { label: string; purpose: string; defaultStyle: string; pageSize: "A4" | "A5" | "thermal"; sections: string[] }> = {
  invoice: { label: "Facture", purpose: "Demander et suivre le règlement d'une vente.", defaultStyle: "ledger", pageSize: "A4", sections: ["seller", "customer", "document-meta", "line-items", "taxes", "totals", "payment-details", "terms", "signature"] },
  quote: { label: "Devis", purpose: "Présenter une proposition chiffrée à accepter avant exécution.", defaultStyle: "proposal", pageSize: "A4", sections: ["seller", "customer", "proposal-summary", "scope", "line-items", "validity", "milestones", "acceptance", "signature"] },
  proforma: { label: "Facture pro forma", purpose: "Présenter une estimation commerciale non définitive.", defaultStyle: "proforma", pageSize: "A4", sections: ["seller", "customer", "document-meta", "line-items", "taxes", "totals", "payment-instructions", "disclaimer"] },
  credit_note: { label: "Avoir", purpose: "Corriger ou annuler tout ou partie d'une facture de référence.", defaultStyle: "credit", pageSize: "A4", sections: ["seller", "customer", "original-invoice", "reason", "credited-lines", "credit-total", "refund-details", "signature"] },
  receipt: { label: "Reçu de paiement", purpose: "Attester un paiement réellement reçu, sans remplacer la facture.", defaultStyle: "thermal", pageSize: "thermal", sections: ["issuer", "receipt-number", "paid-by", "payment-details", "settled-documents", "amount-paid", "balance", "cashier", "qr-code"] },
  purchase_order: { label: "Bon de commande", purpose: "Formaliser une commande adressée à un fournisseur.", defaultStyle: "procurement", pageSize: "A4", sections: ["buyer", "supplier", "order-meta", "ordered-items", "delivery-address", "delivery-window", "approval", "terms"] },
  delivery_note: { label: "Bon de livraison", purpose: "Documenter les quantités expédiées et reçues.", defaultStyle: "logistics", pageSize: "A4", sections: ["sender", "recipient", "delivery-meta", "ordered-delivered-items", "carrier", "condition-check", "receiver-signature"] },
  contract: { label: "Contrat", purpose: "Structurer les parties, clauses, obligations et signatures.", defaultStyle: "legal", pageSize: "A4", sections: ["cover", "parties", "recitals", "clauses", "obligations", "schedule", "annexes", "signatures", "witnesses"] },
  account_statement: { label: "Relevé de compte", purpose: "Présenter les mouvements, soldes et périodes d'un compte.", defaultStyle: "statement", pageSize: "A4", sections: ["account-holder", "period", "opening-balance", "transactions", "debits-credits", "closing-balance", "reconciliation"] },
  payment_reminder: { label: "Relance de paiement", purpose: "Rappeler une échéance et proposer une régularisation.", defaultStyle: "letter", pageSize: "A4", sections: ["letterhead", "recipient", "subject", "overdue-invoices", "amount-due", "payment-options", "call-to-action", "signoff"] },
  expense_voucher: { label: "Justificatif de dépense", purpose: "Tracer une sortie, son motif, son bénéficiaire et sa validation.", defaultStyle: "voucher", pageSize: "A4", sections: ["issuer", "beneficiary", "expense-meta", "expense-lines", "taxes", "amount", "supporting-evidence", "approval"] },
  goods_receipt: { label: "Bon de réception", purpose: "Constater les quantités et la qualité des biens reçus.", defaultStyle: "logistics", pageSize: "A4", sections: ["receiver", "supplier", "purchase-order-ref", "received-items", "quality-check", "discrepancies", "receiver-signature"] },
  service_report: { label: "Rapport d'intervention", purpose: "Décrire une intervention, ses étapes et ses résultats.", defaultStyle: "report", pageSize: "A4", sections: ["client", "location", "intervention-meta", "work-performed", "materials", "observations", "photos", "client-approval"] },
  certificate: { label: "Attestation / certificat", purpose: "Certifier un fait, un résultat ou une participation documentée.", defaultStyle: "certificate", pageSize: "A4", sections: ["issuer", "recipient", "certificate-title", "statement", "reference", "issue-date", "authorized-signature", "stamp"] },
  letter: { label: "Courrier", purpose: "Rédiger une correspondance formelle avec référence et destinataire.", defaultStyle: "letter", pageSize: "A4", sections: ["letterhead", "sender", "recipient", "date", "subject", "body", "attachments", "signoff"] },
  report: { label: "Rapport", purpose: "Présenter une analyse, des indicateurs, des graphiques et des recommandations.", defaultStyle: "report", pageSize: "A4", sections: ["cover", "executive-summary", "methodology", "kpis", "charts", "analysis", "recommendations", "appendix"] },
};

export const documentStyleIds = ["ledger", "proposal", "proforma", "credit", "thermal", "procurement", "logistics", "legal", "statement", "letter", "voucher", "report", "certificate", "minimal", "editorial", "bold", "modern", "classic", "executive", "artisan", "natural", "technical", "luxury", "monochrome"] as const;
export type DocumentStyleId = typeof documentStyleIds[number];

export const documentColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export type DocumentMiniChart = { labels: string[]; values: number[] };

export function parseDocumentMiniChart(content: string): DocumentMiniChart | null {
  if (content.length > 5000) return null;
  try {
    const value = JSON.parse(content) as { labels?: unknown; values?: unknown };
    if (!Array.isArray(value.labels) || !Array.isArray(value.values) || value.labels.length === 0 || value.labels.length > 12 || value.labels.length !== value.values.length) return null;
    if (!value.labels.every((label) => typeof label === "string" && label.trim().length > 0 && label.trim().length <= 32)) return null;
    if (!value.values.every((item) => typeof item === "number" && Number.isFinite(item) && item >= 0 && item <= 1_000_000_000_000)) return null;
    return { labels: value.labels.map((label) => (label as string).trim()), values: value.values as number[] };
  } catch {
    return null;
  }
}
const blockSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,47}$/),
  kind: z.enum(["heading", "text", "image", "divider", "table", "signature", "stamp", "qr", "barcode", "chart", "terms", "timeline"]),
  title: z.string().trim().max(100).default(""),
  content: z.string().max(5000).default(""),
  enabled: z.boolean().default(true),
  order: z.number().int().min(0).max(100),
}).superRefine((block, context) => {
  if (block.kind === "chart" && block.content.trim() && !parseDocumentMiniChart(block.content)) {
    context.addIssue({ code: "custom", message: "Mini-graphique invalide : fournissez 1 à 12 libellés et valeurs numériques positives.", path: ["content"] });
  }
});
export type DocumentDesignBlock = z.infer<typeof blockSchema>;

export const documentTemplateSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(80),
  documentType: z.enum(documentKinds),
  styleId: z.enum(documentStyleIds),
  isDefault: z.boolean().default(false),
  page: z.object({
    size: z.enum(["A4", "A5", "A3", "thermal"]),
    orientation: z.enum(["portrait", "landscape"]),
    margin: z.number().int().min(4).max(32),
    background: documentColorSchema,
  }),
  layout: z.object({
    headerStyle: z.enum(["rule", "band", "editorial", "minimal"]).default("rule"),
    density: z.enum(["compact", "balanced", "spacious"]).default("balanced"),
    tableStyle: z.enum(["classic", "striped", "minimal", "boxed"]).default("classic"),
    totalsAlignment: z.enum(["right", "left", "full"]).default("right"),
    stampPosition: z.enum(["top-right", "bottom-right", "bottom-left"]).default("bottom-right"),
    signatureLayout: z.enum(["side-by-side", "stacked"]).default("side-by-side"),
  }).default({ headerStyle: "rule", density: "balanced", tableStyle: "classic", totalsAlignment: "right", stampPosition: "bottom-right", signatureLayout: "side-by-side" }),
  palette: z.object({
    primary: documentColorSchema,
    accent: documentColorSchema,
    text: documentColorSchema,
    muted: documentColorSchema,
    surface: documentColorSchema,
    border: documentColorSchema,
  }),
  typography: z.object({
    headingFont: z.enum(["Manrope", "DM Sans", "Georgia", "Arial", "Times New Roman"]),
    bodyFont: z.enum(["DM Sans", "Manrope", "Georgia", "Arial", "Times New Roman"]),
    headingSize: z.number().int().min(16).max(44),
    bodySize: z.number().int().min(8).max(16),
    lineHeight: z.number().min(1.1).max(2),
  }),
  visibility: z.object({
    logo: z.boolean(),
    pageNumbers: z.boolean(),
    footer: z.boolean(),
    taxBreakdown: z.boolean(),
    paymentInstructions: z.boolean(),
    signature: z.boolean(),
    stamp: z.boolean(),
    watermark: z.boolean(),
  }),
  labels: z.record(z.string(), z.string().max(80)).default({}),
  blocks: z.array(blockSchema).min(1).max(24),
});
export type DocumentTemplate = z.infer<typeof documentTemplateSchema>;

const palettes: Record<DocumentStyleId, DocumentTemplate["palette"]> = {
  ledger: { primary: "#20242A", accent: "#C9343A", text: "#20242A", muted: "#6D747C", surface: "#F7F6F3", border: "#DADDE0" },
  proposal: { primary: "#1F5B50", accent: "#C18B58", text: "#222A28", muted: "#68746F", surface: "#F4F7F4", border: "#D7E0D9" },
  proforma: { primary: "#526D83", accent: "#B57935", text: "#252B31", muted: "#727B83", surface: "#F5F7F8", border: "#D8DEE2" },
  credit: { primary: "#873F42", accent: "#C9343A", text: "#292426", muted: "#796D70", surface: "#FBF3F2", border: "#E7D5D4" },
  thermal: { primary: "#17191D", accent: "#C9343A", text: "#17191D", muted: "#555B62", surface: "#FFFFFF", border: "#C9CDD1" },
  procurement: { primary: "#344C62", accent: "#B57935", text: "#222A31", muted: "#6B7780", surface: "#F4F6F8", border: "#D5DCE1" },
  logistics: { primary: "#315B54", accent: "#B57935", text: "#202A28", muted: "#6C7773", surface: "#F4F7F5", border: "#D6DFDA" },
  legal: { primary: "#292B2E", accent: "#A17B46", text: "#242424", muted: "#6C6C6C", surface: "#FAF9F6", border: "#D9D6CE" },
  statement: { primary: "#304D63", accent: "#56806F", text: "#222A30", muted: "#68737C", surface: "#F4F7F9", border: "#D5DDE3" },
  letter: { primary: "#252A30", accent: "#C9343A", text: "#252A30", muted: "#737982", surface: "#FBFBFA", border: "#E1E3E5" },
  voucher: { primary: "#65513C", accent: "#B57935", text: "#28241F", muted: "#776F64", surface: "#F8F5F0", border: "#E0D9CE" },
  report: { primary: "#334C60", accent: "#C9343A", text: "#242A2F", muted: "#6D7780", surface: "#F4F6F8", border: "#D9DEE2" },
  certificate: { primary: "#31594B", accent: "#B18A4C", text: "#252B28", muted: "#68746E", surface: "#F7F8F3", border: "#D7DDCF" },
  minimal: { primary: "#272A2F", accent: "#C9343A", text: "#272A2F", muted: "#747B82", surface: "#FFFFFF", border: "#E3E5E7" },
  editorial: { primary: "#3C3C37", accent: "#9B654D", text: "#2B2B27", muted: "#77746C", surface: "#F7F5F0", border: "#E0DDD5" },
  bold: { primary: "#20242A", accent: "#B34A3E", text: "#20242A", muted: "#6E747B", surface: "#F2F3F4", border: "#D1D5D8" },
  modern: { primary: "#293B4A", accent: "#C9343A", text: "#252C32", muted: "#69747D", surface: "#F3F6F8", border: "#D8E0E5" },
  classic: { primary: "#34312D", accent: "#A47B4B", text: "#292724", muted: "#777168", surface: "#FAF8F3", border: "#DED9CF" },
  executive: { primary: "#263746", accent: "#A77B42", text: "#222B32", muted: "#69747C", surface: "#F2F5F7", border: "#D5DDE2" },
  artisan: { primary: "#704A3D", accent: "#C27D4E", text: "#302723", muted: "#806F66", surface: "#FAF3ED", border: "#E7D6C9" },
  natural: { primary: "#385B4A", accent: "#A88A53", text: "#27342D", muted: "#6E7A70", surface: "#F3F6EF", border: "#D9E0D2" },
  technical: { primary: "#344B5C", accent: "#B57935", text: "#202B34", muted: "#667783", surface: "#EFF3F6", border: "#D0D9E0" },
  luxury: { primary: "#292724", accent: "#B08B50", text: "#292724", muted: "#777168", surface: "#F8F5EE", border: "#DDD4C4" },
  monochrome: { primary: "#25282C", accent: "#777F87", text: "#25282C", muted: "#747B82", surface: "#F4F5F6", border: "#D8DBDE" },
};

function block(id: string, kind: DocumentDesignBlock["kind"], title: string, order: number, content = ""): DocumentDesignBlock {
  return { id, kind, title, content, enabled: true, order };
}

export function getDefaultDocumentTemplate(documentType: DocumentKind): DocumentTemplate {
  const meta = documentKindMeta[documentType];
  const styleId = meta.defaultStyle as DocumentStyleId;
  const base: DocumentTemplate = {
    name: `${meta.label} · ${styleId === "thermal" ? "Ticket" : "Signature Pactora"}`,
    documentType,
    styleId,
    isDefault: false,
    page: { size: meta.pageSize, orientation: "portrait", margin: meta.pageSize === "thermal" ? 8 : 18, background: "#FFFFFF" },
    layout: {
      headerStyle: documentType === "quote" ? "editorial" : documentType === "receipt" ? "minimal" : "rule",
      density: documentType === "receipt" ? "compact" : documentType === "contract" ? "spacious" : "balanced",
      tableStyle: documentType === "receipt" ? "minimal" : documentType === "delivery_note" ? "boxed" : "classic",
      totalsAlignment: documentType === "quote" ? "full" : "right",
      stampPosition: documentType === "certificate" ? "top-right" : "bottom-right",
      signatureLayout: documentType === "contract" ? "stacked" : "side-by-side",
    },
    palette: { ...palettes[styleId] },
    typography: { headingFont: styleId === "legal" || styleId === "certificate" ? "Georgia" : "Manrope", bodyFont: "DM Sans", headingSize: 26, bodySize: 10, lineHeight: 1.45 },
    visibility: { logo: true, pageNumbers: meta.pageSize !== "thermal", footer: true, taxBreakdown: ["invoice", "credit_note", "proforma"].includes(documentType), paymentInstructions: ["invoice", "proforma", "receipt"].includes(documentType), signature: ["quote", "contract", "purchase_order", "delivery_note", "certificate"].includes(documentType), stamp: ["contract", "certificate", "receipt"].includes(documentType), watermark: false },
    labels: {},
    blocks: meta.sections.map((section, index) => block(section, section.includes("signature") ? "signature" : section.includes("items") || section === "transactions" ? "table" : section === "charts" ? "chart" : section === "stamp" ? "stamp" : section === "qr-code" ? "qr" : section === "clauses" ? "terms" : "text", section.replaceAll("-", " "), index)),
  };
  return documentTemplateSchema.parse(base);
}

export function validateDocumentTemplate(input: unknown): DocumentTemplate {
  return documentTemplateSchema.parse(input);
}

export function duplicateDocumentTemplate(template: DocumentTemplate, name = `${template.name} · copie`): DocumentTemplate {
  const copy = { ...template };
  delete copy.id;
  return documentTemplateSchema.parse({ ...copy, name, isDefault: false, blocks: copy.blocks.map((item) => ({ ...item })) });
}

export function isTemplateCompatible(template: DocumentTemplate, documentType: DocumentKind): boolean {
  return template.documentType === documentType;
}

export const documentStyleLabels: Record<DocumentStyleId, string> = {
  ledger: "Registre professionnel", proposal: "Proposition commerciale", proforma: "Pro forma", credit: "Avoir structuré",
  thermal: "Ticket thermique", procurement: "Approvisionnement", logistics: "Logistique", legal: "Juridique",
  statement: "Relevé financier", letter: "Correspondance", voucher: "Justificatif", report: "Rapport analytique",
  certificate: "Certificat officiel", minimal: "Minimal", editorial: "Éditorial", bold: "Contraste fort",
  modern: "Moderne", classic: "Classique", executive: "Direction", artisan: "Artisanal",
  natural: "Naturel", technical: "Technique", luxury: "Prestige", monochrome: "Monochrome",
};

type DocumentStyleProfile = {
  layout: Pick<DocumentTemplate["layout"], "headerStyle" | "density" | "tableStyle" | "totalsAlignment">;
  typography: DocumentTemplate["typography"];
};

const documentStyleProfiles: Record<DocumentStyleId, DocumentStyleProfile> = {
  ledger: { layout: { headerStyle: "rule", density: "balanced", tableStyle: "classic", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 26, bodySize: 10, lineHeight: 1.45 } },
  proposal: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "full" }, typography: { headingFont: "Georgia", bodyFont: "DM Sans", headingSize: 32, bodySize: 11, lineHeight: 1.6 } },
  proforma: { layout: { headerStyle: "band", density: "balanced", tableStyle: "classic", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "Arial", headingSize: 25, bodySize: 10, lineHeight: 1.45 } },
  credit: { layout: { headerStyle: "rule", density: "compact", tableStyle: "boxed", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "Arial", headingSize: 24, bodySize: 9, lineHeight: 1.35 } },
  thermal: { layout: { headerStyle: "minimal", density: "compact", tableStyle: "minimal", totalsAlignment: "full" }, typography: { headingFont: "Arial", bodyFont: "Arial", headingSize: 20, bodySize: 9, lineHeight: 1.25 } },
  procurement: { layout: { headerStyle: "band", density: "balanced", tableStyle: "boxed", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 25, bodySize: 10, lineHeight: 1.4 } },
  logistics: { layout: { headerStyle: "rule", density: "compact", tableStyle: "boxed", totalsAlignment: "left" }, typography: { headingFont: "Manrope", bodyFont: "Arial", headingSize: 23, bodySize: 9, lineHeight: 1.35 } },
  legal: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "right" }, typography: { headingFont: "Georgia", bodyFont: "Times New Roman", headingSize: 30, bodySize: 11, lineHeight: 1.8 } },
  statement: { layout: { headerStyle: "minimal", density: "compact", tableStyle: "striped", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "Arial", headingSize: 23, bodySize: 9, lineHeight: 1.35 } },
  letter: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "right" }, typography: { headingFont: "Georgia", bodyFont: "Georgia", headingSize: 27, bodySize: 11, lineHeight: 1.7 } },
  voucher: { layout: { headerStyle: "band", density: "balanced", tableStyle: "boxed", totalsAlignment: "full" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 24, bodySize: 10, lineHeight: 1.45 } },
  report: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "striped", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 32, bodySize: 10, lineHeight: 1.6 } },
  certificate: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "full" }, typography: { headingFont: "Georgia", bodyFont: "Georgia", headingSize: 36, bodySize: 12, lineHeight: 1.7 } },
  minimal: { layout: { headerStyle: "minimal", density: "balanced", tableStyle: "minimal", totalsAlignment: "right" }, typography: { headingFont: "DM Sans", bodyFont: "DM Sans", headingSize: 22, bodySize: 10, lineHeight: 1.4 } },
  editorial: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "left" }, typography: { headingFont: "Georgia", bodyFont: "DM Sans", headingSize: 34, bodySize: 11, lineHeight: 1.65 } },
  bold: { layout: { headerStyle: "band", density: "compact", tableStyle: "boxed", totalsAlignment: "full" }, typography: { headingFont: "Manrope", bodyFont: "Manrope", headingSize: 30, bodySize: 10, lineHeight: 1.35 } },
  modern: { layout: { headerStyle: "minimal", density: "balanced", tableStyle: "striped", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 28, bodySize: 10, lineHeight: 1.5 } },
  classic: { layout: { headerStyle: "rule", density: "balanced", tableStyle: "classic", totalsAlignment: "right" }, typography: { headingFont: "Georgia", bodyFont: "Times New Roman", headingSize: 27, bodySize: 10, lineHeight: 1.55 } },
  executive: { layout: { headerStyle: "band", density: "spacious", tableStyle: "minimal", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 32, bodySize: 10, lineHeight: 1.55 } },
  artisan: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "boxed", totalsAlignment: "left" }, typography: { headingFont: "Georgia", bodyFont: "Georgia", headingSize: 29, bodySize: 11, lineHeight: 1.65 } },
  natural: { layout: { headerStyle: "rule", density: "spacious", tableStyle: "striped", totalsAlignment: "left" }, typography: { headingFont: "Manrope", bodyFont: "DM Sans", headingSize: 27, bodySize: 10, lineHeight: 1.6 } },
  technical: { layout: { headerStyle: "band", density: "compact", tableStyle: "boxed", totalsAlignment: "right" }, typography: { headingFont: "Arial", bodyFont: "Arial", headingSize: 23, bodySize: 9, lineHeight: 1.35 } },
  luxury: { layout: { headerStyle: "editorial", density: "spacious", tableStyle: "minimal", totalsAlignment: "full" }, typography: { headingFont: "Georgia", bodyFont: "Georgia", headingSize: 34, bodySize: 11, lineHeight: 1.7 } },
  monochrome: { layout: { headerStyle: "minimal", density: "compact", tableStyle: "striped", totalsAlignment: "right" }, typography: { headingFont: "Manrope", bodyFont: "Arial", headingSize: 24, bodySize: 9, lineHeight: 1.35 } },
};

export function getDocumentStyleProfile(styleId: DocumentStyleId): DocumentStyleProfile {
  const profile = documentStyleProfiles[styleId];
  return { layout: { ...profile.layout }, typography: { ...profile.typography } };
}

export function getDocumentStylePalette(styleId: DocumentStyleId): DocumentTemplate["palette"] {
  return { ...palettes[styleId] };
}
