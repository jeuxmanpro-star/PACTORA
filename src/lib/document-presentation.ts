export const documentPresentationThemes = [
  { value: "classic", label: "Classique", description: "Présentation institutionnelle et équilibrée." },
  { value: "editorial", label: "Éditorial", description: "Hiérarchie typographique et accent de marque." },
  { value: "minimal", label: "Minimal", description: "Mise en page sobre avec beaucoup d’espace." },
  { value: "ledger", label: "Registre", description: "Présentation structurée, dense et comptable." },
] as const;

export type DocumentPresentationTheme = (typeof documentPresentationThemes)[number]["value"];

const documentTypeLabels: Record<string, string> = {
  quote: "Devis",
  invoice: "Facture",
  proforma: "Facture pro forma",
  credit_note: "Avoir",
  purchase_order: "Bon de commande",
  delivery_note: "Bon de livraison",
};

export function getDocumentTypeLabel(type: string): string {
  return documentTypeLabels[type] ?? "Document commercial";
}

const documentStatusLabels: Record<string, string> = {
  draft: "Brouillon",
  sent: "Émis",
  accepted: "Accepté",
  rejected: "Refusé",
  partially_paid: "Partiellement payé",
  paid: "Payé",
  overdue: "En retard",
  void: "Annulé",
};

export function getDocumentStatusLabel(status: string): string {
  return documentStatusLabels[status] ?? "Statut non défini";
}
