export type DocumentTemplateCategory =
  | "invoice" | "receipt" | "quote" | "purchase_order" | "deposit_slip"
  | "voucher" | "coupon" | "administrative" | "delivery_note";

export interface DocumentTemplate {
  id: string;
  category: DocumentTemplateCategory;
  name: string;
  description: string;
  accent: string;
  muted: string;
  paper: string;
  density: "airy" | "balanced" | "compact";
  header: "split" | "centered" | "band" | "minimal";
  border: "solid" | "double" | "dashed" | "none";
  typography: "modern" | "editorial" | "classic" | "mono";
}

const designs = [
  ["simple", "Simple", "Une hiérarchie discrète et lisible.", "#344054", "#667085", "#FFFFFF", "airy", "minimal", "solid", "modern"],
  ["professional", "Professionnel", "Une présentation métier équilibrée.", "#174A7E", "#667085", "#FFFFFF", "balanced", "split", "solid", "modern"],
  ["modern", "Moderne", "Des contrastes nets et une composition actuelle.", "#176B87", "#58717B", "#FFFFFF", "balanced", "band", "solid", "modern"],
  ["elegant", "Élégant", "Une composition raffinée et espacée.", "#76536D", "#786C79", "#FFFEFC", "airy", "centered", "solid", "editorial"],
  ["premium", "Premium", "Une identité visuelle sobre et valorisante.", "#8A6A3E", "#776B5A", "#FFFEFA", "airy", "split", "double", "editorial"],
  ["minimal", "Minimal", "Le contenu au premier plan, sans décoration.", "#30343B", "#777D86", "#FFFFFF", "airy", "minimal", "none", "modern"],
  ["airy", "Aéré", "Des blocs espacés pour une lecture confortable.", "#426B63", "#6D7E79", "#FFFFFF", "airy", "split", "solid", "classic"],
  ["compact", "Compact", "Une densité maîtrisée pour économiser le papier.", "#425466", "#687786", "#FFFFFF", "compact", "band", "solid", "classic"],
  ["rose", "Rose", "Une palette rose douce et professionnelle.", "#B64E78", "#866A78", "#FFFDFE", "balanced", "split", "solid", "modern"],
  ["blue", "Bleu", "Une palette bleue institutionnelle.", "#2456A6", "#66758D", "#FFFFFF", "balanced", "band", "solid", "modern"],
  ["green", "Vert", "Une palette naturelle et rassurante.", "#26745A", "#65796F", "#FFFFFF", "balanced", "split", "solid", "classic"],
  ["monochrome", "Noir & blanc", "Un rendu monochrome adapté à l'impression.", "#202124", "#6B7280", "#FFFFFF", "compact", "minimal", "solid", "classic"],
  ["vibrant", "Coloré", "Un accent vif pour les documents promotionnels.", "#C04B37", "#7B6A65", "#FFFEFC", "balanced", "band", "solid", "modern"],
  ["creative", "Créatif", "Une mise en page expressive mais structurée.", "#6547A5", "#756B8A", "#FFFFFF", "airy", "centered", "dashed", "editorial"],
  ["geometric", "Géométrique", "Des repères visuels et des blocs affirmés.", "#246C83", "#647780", "#FFFFFF", "balanced", "band", "double", "modern"],
  ["classic", "Classique", "Une présentation traditionnelle et stable.", "#8A3939", "#766C6C", "#FFFFFF", "balanced", "split", "double", "classic"],
  ["luxury", "Luxe", "Des accents profonds et une typographie éditoriale.", "#6E5736", "#807766", "#FCFAF5", "airy", "centered", "double", "editorial"],
  ["industrial", "Industriel", "Un registre technique et fonctionnel.", "#46515C", "#6F7780", "#FDFDFD", "compact", "band", "solid", "mono"],
  ["commercial", "Commercial", "Les références et totaux sont mis en évidence.", "#C34F2E", "#786D68", "#FFFFFF", "balanced", "split", "solid", "modern"],
  ["institutional", "Institutionnel", "Une présentation formelle pour les organismes.", "#1F4775", "#65758A", "#FFFFFF", "balanced", "centered", "double", "classic"],
  ["dark-accent", "Accent sombre", "Une identité sombre avec un papier clair.", "#26364A", "#657184", "#FFFFFF", "balanced", "band", "solid", "modern"],
  ["editorial", "Éditorial", "Une hiérarchie typographique marquée.", "#913D35", "#796B68", "#FFFEFC", "airy", "centered", "solid", "editorial"],
  ["nature", "Nature", "Des tons végétaux et une lecture apaisée.", "#52734A", "#72806D", "#FCFDF9", "airy", "split", "dashed", "classic"],
  ["ledger", "Registre", "Un rendu comptable structuré et dense.", "#85633A", "#746B5F", "#FFFEFA", "compact", "band", "double", "mono"],
] as const;

const categories: Array<{ id: DocumentTemplateCategory; label: string }> = [
  { id: "invoice", label: "Factures" },
  { id: "receipt", label: "Reçus et quittances" },
  { id: "quote", label: "Devis" },
  { id: "purchase_order", label: "Bons de commande et d’achat" },
  { id: "deposit_slip", label: "Bordereaux et dépôts" },
  { id: "voucher", label: "Bons et justificatifs" },
  { id: "coupon", label: "Coupons et bons cadeaux" },
  { id: "administrative", label: "Documents administratifs" },
  { id: "delivery_note", label: "Bons de livraison" },
];

export const documentTemplateCategories = categories;

export const documentTemplates: DocumentTemplate[] = categories.flatMap((category) =>
  designs.map(([slug, name, description, accent, muted, paper, density, header, border, typography]) => ({
    id: `${category.id}-${slug}`,
    category: category.id,
    name,
    description,
    accent,
    muted,
    paper,
    density,
    header,
    border,
    typography,
  })),
);

export function getDocumentTemplateCategory(documentType: string): DocumentTemplateCategory {
  if (documentType === "receipt") return "receipt";
  if (documentType === "quote") return "quote";
  if (documentType === "purchase_order") return "purchase_order";
  if (documentType === "delivery_note") return "delivery_note";
  if (documentType === "deposit_slip") return "deposit_slip";
  if (documentType === "voucher") return "voucher";
  if (documentType === "coupon") return "coupon";
  if (["letter", "certificate", "report", "administrative"].includes(documentType)) return "administrative";
  return "invoice";
}

export function getDocumentTemplates(category: DocumentTemplateCategory): DocumentTemplate[] {
  return documentTemplates.filter((template) => template.category === category);
}

export function getDocumentTemplate(category: DocumentTemplateCategory, id: string): DocumentTemplate | undefined {
  return getDocumentTemplates(category).find((template) => template.id === id);
}

export const stampTemplatePresets = [
  ["round-official", "Cachet officiel rond", "circle", "navy", "DOCUMENT OFFICIEL", "VALIDÉ", "SERVICE ADMINISTRATIF"],
  ["round-company", "Sceau d’entreprise", "circle", "navy", "NOM DE L’ENTREPRISE", "LOGO", "BURKINA FASO"],
  ["round-school", "Cachet d’établissement", "circle", "green", "ÉTABLISSEMENT", "SCOLARITÉ", "ANNÉE ACADÉMIQUE"],
  ["round-paid", "Paiement reçu", "circle", "green", "PAIEMENT REÇU", "PAYÉ", "CAISSE"],
  ["round-copy", "Copie conforme", "circle", "navy", "COPIE", "CONFORME", "ORIGINAL"],
  ["round-archive", "Archives", "circle", "black", "DOCUMENT ARCHIVÉ", "ARCHIVES", "RÉFÉRENCE"],
  ["round-approved", "Approuvé", "circle", "green", "APPROUVÉ", "✓", "DIRECTION"],
  ["round-received", "Courrier reçu", "circle", "navy", "COURRIER REÇU", "ENTRÉE", "SECRÉTARIAT"],
  ["round-accounting", "Comptabilité", "circle", "navy", "SERVICE COMPTABLE", "COMPTABILITÉ", "CONTRÔLÉ"],
  ["round-library", "Bibliothèque", "circle", "green", "BIBLIOTHÈQUE", "ENREGISTRÉ", "DOCUMENT"],
  ["oval-confidential", "Confidentiel ovale", "oval", "red", "CONFIDENTIEL", "PRIVÉ", "USAGE RESTREINT"],
  ["oval-urgent", "Urgent ovale", "oval", "red", "TRAITEMENT URGENT", "PRIORITAIRE", "À TRAITER"],
  ["oval-original", "Original ovale", "oval", "navy", "DOCUMENT ORIGINAL", "ORIGINAL", "COPIE"],
  ["oval-verified", "Vérifié ovale", "oval", "green", "DOCUMENT VÉRIFIÉ", "CONTRÔLÉ", "CONFORME"],
  ["oval-cancelled", "Annulé ovale", "oval", "red", "DOCUMENT ANNULÉ", "ANNULÉ", "SANS EFFET"],
  ["oval-draft", "Brouillon ovale", "oval", "black", "DOCUMENT DE TRAVAIL", "BROUILLON", "NON ÉMIS"],
  ["oval-export", "Exporté ovale", "oval", "navy", "DOCUMENT EXPORTÉ", "EXPORT", "COPIE NUMÉRIQUE"],
  ["oval-checked", "Contrôle ovale", "oval", "green", "CONTRÔLE EFFECTUÉ", "VÉRIFIÉ", "CONTRÔLE"],
  ["oval-rejected", "Refusé ovale", "oval", "red", "DEMANDE REFUSÉE", "REFUSÉ", "DÉCISION"],
  ["oval-valid", "Valide ovale", "oval", "green", "DOCUMENT VALIDE", "VALIDE", "VÉRIFICATION"],
  ["rect-paid", "Payé rectangle", "rectangle", "navy", "PAYÉ", "RÈGLEMENT REÇU", "ACQUITTÉ"],
  ["rect-unpaid", "Non payé rectangle", "rectangle", "red", "NON PAYÉ", "EN ATTENTE", "RÈGLEMENT"],
  ["rect-partial", "Paiement partiel", "rectangle", "navy", "PAIEMENT PARTIEL", "ACOMPTE", "SOLDE RESTANT"],
  ["rect-deposit", "Dépôt reçu", "rectangle", "green", "DÉPÔT REÇU", "ENREGISTRÉ", "CAISSE"],
  ["rect-refund", "Remboursé", "rectangle", "green", "REMBOURSÉ", "RESTITUÉ", "OPÉRATION"],
  ["rect-approved", "Bon pour accord", "rectangle", "green", "BON POUR ACCORD", "APPROUVÉ", "SIGNATURE REQUISE"],
  ["rect-signed", "Signé", "rectangle", "navy", "SIGNATURE APPOSÉE", "SIGNÉ", "À VÉRIFIER"],
  ["rect-copy", "Copie", "rectangle", "black", "COPIE DU DOCUMENT", "COPIE", "NE PAS MODIFIER"],
  ["rect-delivered", "Livré", "rectangle", "green", "LIVRAISON EFFECTUÉE", "LIVRÉ", "RÉCEPTION"],
  ["rect-shipped", "Expédié", "rectangle", "navy", "MARCHANDISE EXPÉDIÉE", "EXPÉDIÉ", "LOGISTIQUE"],
  ["rect-received", "Reçu", "rectangle", "green", "DOCUMENT REÇU", "REÇU", "DATE"],
  ["rect-checked", "Contrôlé", "rectangle", "navy", "CONTRÔLE QUALITÉ", "CONTRÔLÉ", "CONFORMITÉ"],
  ["rect-valid", "Valide", "rectangle", "green", "VALIDÉ", "CONFORME", "DOSSIER"],
  ["rect-rejected", "Rejeté", "rectangle", "red", "DOSSIER REJETÉ", "REJETÉ", "DÉCISION"],
  ["rect-internal", "Usage interne", "rectangle", "black", "USAGE INTERNE", "INTERNE", "DIFFUSION LIMITÉE"],
  ["rect-accounting", "Comptabilisé", "rectangle", "navy", "ÉCRITURE COMPTABLE", "COMPTABILISÉ", "GRAND LIVRE"],
  ["rect-processed", "Traité", "rectangle", "green", "DOSSIER TRAITÉ", "TRAITÉ", "SERVICE"],
  ["rect-registered", "Enregistré", "rectangle", "navy", "ENREGISTRÉ", "N° RÉFÉRENCE", "REGISTRE"],
  ["rect-duplicate", "Duplicata", "rectangle", "red", "DUPLICATA", "COPIE", "DOCUMENT"],
  ["rect-visa", "Visa", "rectangle", "navy", "VISA ADMINISTRATIF", "VISA", "RESPONSABLE"],
  ["round-quality", "Qualité", "circle", "green", "ASSURANCE QUALITÉ", "QUALITÉ", "CONTRÔLÉ"],
  ["round-finance", "Finance", "circle", "navy", "DIRECTION FINANCIÈRE", "FINANCE", "VALIDATION"],
  ["round-human", "Ressources humaines", "circle", "navy", "RESSOURCES HUMAINES", "RH", "DOSSIER"],
  ["round-purchase", "Achats", "circle", "green", "SERVICE DES ACHATS", "ACHATS", "APPROVISIONNEMENT"],
  ["round-sales", "Ventes", "circle", "navy", "SERVICE COMMERCIAL", "VENTES", "CLIENT"],
  ["round-security", "Sécurité", "circle", "red", "ACCÈS CONTRÔLÉ", "SÉCURITÉ", "AUTORISATION"],
  ["round-education", "Éducation", "circle", "green", "ÉCOLE / INSTITUT", "SCOLARITÉ", "SECRÉTARIAT"],
  ["oval-finance", "Finance ovale", "oval", "navy", "DIRECTION FINANCIÈRE", "FINANCE", "COMPTABILITÉ"],
  ["oval-administration", "Administration ovale", "oval", "green", "ADMINISTRATION", "SERVICE", "ORGANISATION"],
  ["rect-official", "Officiel rectangle", "rectangle", "navy", "CACHEt OFFICIEL", "OFFICIEL", "ORGANISATION"],
] as const;

export const stampTemplatePresets = stampTemplatePresets.map(([id, name, shape, color, topLine, centerText, bottomLine]) => ({
  id, name, shape, color, topLine, centerText, bottomLine,
}));
