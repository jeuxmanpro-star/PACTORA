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

/** Format a database DATE without allowing the browser timezone to shift its calendar day. */
export function formatSalesDocumentDate(value: string, locale: string): string {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return value || "Date non renseignée";
  const date = new Date(`${value}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return "Date invalide";
  }
  try {
    return new Intl.DateTimeFormat(locale || "fr", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date).replace(/\\.$/, "");
  } catch {
    return new Intl.DateTimeFormat("fr", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date).replace(/\\.$/, "");
  }
}
