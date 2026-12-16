"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatMinorAmount } from "@/lib/money";

type SalesDocument = {
  id: string;
  document_number: string;
  document_type: string;
  status: string;
  issue_date: string;
  due_date: string | null;
  total_minor: number | string;
  currency: string;
  contact_id: string | null;
  contact_name: string;
};

const typeLabels: Record<string, string> = {
  invoice: "Facture",
  quote: "Devis",
  proforma: "Pro forma",
  credit_note: "Avoir",
  purchase_order: "Bon de commande",
  delivery_note: "Bon de livraison",
};
const statusLabels: Record<string, string> = {
  draft: "Brouillon",
  sent: "Émis",
  accepted: "Accepté",
  rejected: "Refusé",
  partially_paid: "Partiellement payé",
  paid: "Payé",
  overdue: "En retard",
  void: "Annulé",
};

export function SalesDocumentWorkspace({ organizationId, documents }: { organizationId: string; documents: SalesDocument[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const filtered = useMemo(() => documents.filter((document) => {
    const matchesKind = kind === "all" || document.document_type === kind;
    const matchesStatus = status === "all" || document.status === status;
    const haystack = [document.document_number, document.contact_name, typeLabels[document.document_type] ?? document.document_type].join(" ").toLocaleLowerCase("fr");
    return matchesKind && matchesStatus && haystack.includes(query.trim().toLocaleLowerCase("fr"));
  }), [documents, kind, status, query]);

  return (
    <div className="billing-register">
      <div className="billing-toolbar">
        <label className="billing-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un numéro ou un contact…" aria-label="Rechercher un document"/></label>
        <label className="billing-select-label"><span>Type</span><select value={kind} onChange={(event) => setKind(event.target.value)}><option value="all">Tous les types</option><option value="invoice">Factures</option><option value="quote">Devis</option><option value="proforma">Pro forma</option><option value="credit_note">Avoirs</option><option value="purchase_order">Bons de commande</option><option value="delivery_note">Bons de livraison</option></select></label>
        <label className="billing-select-label"><span>Statut</span><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Tous les statuts</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <span className="billing-result-count">{filtered.length} / {documents.length}</span>
      </div>
      {filtered.length ? <div className="billing-document-list">
        {filtered.map((document, index) => (
          <Link href={`/app/${organizationId}/documents/${document.id}`} className="billing-document-row" key={document.id} style={{ ["--billing-row-index" as string]: index }}>
            <span className={`billing-document-icon billing-icon-${document.document_type}`} aria-hidden="true">{document.document_type === "invoice" ? "▤" : document.document_type === "quote" ? "◇" : "▧"}</span>
            <span className="billing-document-main"><strong>{document.document_number}</strong><small>{typeLabels[document.document_type] ?? document.document_type} · {document.contact_name}</small></span>
            <span className="billing-document-date"><small>ÉMIS LE</small>{document.issue_date}</span>
            <span className={`billing-status billing-status-${document.status}`}>{statusLabels[document.status] ?? document.status}</span>
            <strong className="billing-document-amount">{formatMinorAmount(BigInt(String(document.total_minor)), document.currency)}</strong>
            <span className="billing-document-arrow" aria-hidden="true">↗</span>
          </Link>
        ))}
      </div> : <div className="workspace-empty billing-empty"><span className="empty-symbol">⌕</span><h3>Aucun document correspondant</h3><p>Essayez une autre recherche ou modifiez les filtres sélectionnés.</p></div>}
    </div>
  );
}
