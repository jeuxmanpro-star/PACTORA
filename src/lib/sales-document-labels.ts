const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  quote: "Devis",
  invoice: "Facture",
  proforma: "Facture pro forma",
  credit_note: "Avoir",
  purchase_order: "Bon de commande",
  delivery_note: "Bon de livraison",
};

const DOCUMENT_STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  sent: "Envoyé",
  accepted: "Accepté",
  rejected: "Refusé",
  partially_paid: "Partiellement payé",
  paid: "Payé",
  overdue: "En retard",
  void: "Annulé",
};

function humanizeUnknownCode(value: string): string {
  const normalized = value.trim().replaceAll("_", " ").replaceAll("-", " ");
  if (!normalized) return "Non renseigné";
  return normalized.charAt(0).toLocaleUpperCase("fr") + normalized.slice(1);
}

export function getSalesDocumentTypeLabel(type: string): string {
  return DOCUMENT_TYPE_LABELS[type] ?? humanizeUnknownCode(type);
}

export function getSalesDocumentStatusLabel(status: string): string {
  return DOCUMENT_STATUS_LABELS[status] ?? humanizeUnknownCode(status);
}
