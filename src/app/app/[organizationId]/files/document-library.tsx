"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { UploadDocumentForm } from "./upload-form";

type PrivateDocument = {
  id: string;
  title: string;
  document_type: string;
  status: string;
  updated_at: string;
};

const categories = [
  { id: "all", label: "Tout" },
  { id: "invoice", label: "Factures" },
  { id: "quote", label: "Devis" },
  { id: "contract", label: "Contrats" },
  { id: "receipt", label: "Reçus" },
  { id: "other", label: "Autres" },
];

const typeLabels: Record<string, string> = {
  invoice: "Facture",
  quote: "Devis",
  contract: "Contrat",
  receipt: "Reçu",
  purchase_order: "Bon de commande",
  delivery_note: "Bon de livraison",
  identity: "Identité",
  other: "Autre",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function DocumentLibrary({
  organizationId,
  documents,
  canEditFiles,
}: {
  organizationId: string;
  documents: PrivateDocument[];
  canEditFiles: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("newest");
  const [compact, setCompact] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [toast, setToast] = useState("");

  const visibleDocuments = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("fr");
    return documents
      .filter((document) => category === "all" || (category === "other"
        ? !["invoice", "quote", "contract", "receipt"].includes(document.document_type)
        : document.document_type === category))
      .filter((document) => !normalized || [document.title, document.document_type, typeLabels[document.document_type] ?? ""]
        .some((value) => value.toLocaleLowerCase("fr").includes(normalized)))
      .sort((a, b) => sort === "oldest"
        ? new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()
        : sort === "title"
          ? a.title.localeCompare(b.title, "fr")
          : new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [documents, category, query, sort]);

  const selectedVisible = visibleDocuments.filter((document) => selected.includes(document.id)).length;
  const categoryCounts = useMemo(() => documents.reduce<Record<string, number>>((counts, document) => {
    counts[document.document_type] = (counts[document.document_type] ?? 0) + 1;
    return counts;
  }, {}), [documents]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function toggleSelected(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function selectVisible() {
    const ids = visibleDocuments.map((document) => document.id);
    setSelected((current) => selectedVisible === ids.length
      ? current.filter((id) => !ids.includes(id))
      : [...new Set([...current, ...ids])]);
  }

  function closeUpload() {
    dialogRef.current?.close();
  }

  function uploaded() {
    closeUpload();
    router.refresh();
    notify("Document ajouté au coffre privé.");
  }

  return (
    <div className="pactora-library">
      <section className="vault-hero">
        <div className="vault-hero-copy">
          <p className="eyebrow">PACTORA / ESPACE DOCUMENTAIRE</p>
          <h1>Tout est à sa place.</h1>
          <p>Un coffre privé pour vos pièces importantes. Chaque fichier reste rattaché à votre organisation et à son historique.</p>
          <div className="vault-trust-line"><span className="vault-trust-dot" /> Accès contrôlé <span>·</span> Versions conservées <span>·</span> Stockage privé</div>
        </div>
        <div className="vault-glass-object" aria-hidden="true"><span className="vault-glass-sheet sheet-back"/><span className="vault-glass-sheet sheet-front"><i/><i/><i/></span><b>P</b></div>
        <span className="vault-hero-index">ARCHIVE / 01</span>
      </section>

      <section className="vault-metrics" aria-label="Résumé du coffre">
        <article><span className="vault-metric-icon">▤</span><span>Documents archivés</span><strong>{documents.length.toLocaleString("fr-FR")}</strong><small>Fichiers actifs dans cet espace</small></article>
        <article><span className="vault-metric-icon metric-violet">◫</span><span>Types de documents</span><strong>{Object.keys(categoryCounts).length.toLocaleString("fr-FR")}</strong><small>Catégories représentées</small></article>
        <article><span className="vault-metric-icon metric-green">⌁</span><span>Historique</span><strong>SHA-256</strong><small>Empreinte des versions disponibles</small></article>
      </section>

      <section className="vault-library-panel">
        <div className="vault-library-heading">
          <div><p className="eyebrow">VOTRE ARCHIVE</p><h2>Bibliothèque documentaire</h2><p>{documents.length} document(s) dans votre coffre</p></div>
          {canEditFiles ? (
            <button type="button" className="vault-upload-trigger" data-glass-host="" onClick={() => dialogRef.current?.showModal()}>
              <GlassLayer material="tinted" tint={0.24} optics={{ refraction: 1.1, rimShine: 0.45 }} />
              <span aria-hidden="true">＋</span> Ajouter un document <span aria-hidden="true">↗</span>
            </button>
          ) : <span className="vault-readonly-pill">Consultation seule</span>}
        </div>

        <div className="vault-toolbar">
          <label className="vault-search"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un document…" aria-label="Rechercher un document"/>{query && <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche">×</button>}</label>
          <label className="vault-sort"><span>Trier</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="newest">Plus récents</option><option value="oldest">Plus anciens</option><option value="title">Nom A–Z</option></select></label>
          <button type="button" role="switch" aria-checked={compact} className="vault-view-switch" onClick={() => setCompact((value) => !value)}><span className="vault-switch-track"><i/></span><span>{compact ? "Vue compacte" : "Vue détaillée"}</span></button>
        </div>

        <div className="vault-filter-row" role="group" aria-label="Filtrer par catégorie">
          <span className="vault-filter-lens" aria-hidden="true" data-glass-host="" style={{ transform: `translateX(calc(${Math.max(0, categories.findIndex((item) => item.id === category)) * 100}% + ${Math.max(0, categories.findIndex((item) => item.id === category)) * 5}px))` } as CSSProperties}><GlassLayer material="tinted" tint={0.38} swell={false} pull={false} optics={{ refraction: 1.2, rimShine: 0.4 }}/></span>
          {categories.map((item) => {
            const count = item.id === "all" ? documents.length : item.id === "other"
              ? documents.filter((document) => !["invoice", "quote", "contract", "receipt"].includes(document.document_type)).length
              : categoryCounts[item.id] ?? 0;
            const active = category === item.id;
            return <button type="button" role="tab" aria-selected={active} className={`vault-filter-tab ${active ? "is-active" : ""}`} aria-pressed={active} data-glass-host="" key={item.id} onClick={() => setCategory(item.id)}>
              {active && <GlassLayer material="tinted" tint={0.38} swell={false} pull={false} optics={{ refraction: 1.2, rimShine: 0.4 }}/>}
              <span>{item.label}</span><small>{count}</small>
            </button>;
          })}
        </div>

        <div className="vault-selection-bar">
          <label className="vault-select-all"><input type="checkbox" checked={visibleDocuments.length > 0 && selectedVisible === visibleDocuments.length} onChange={selectVisible} disabled={!visibleDocuments.length}/><span>Sélectionner les résultats</span></label>
          <span>{selected.length ? <><strong>{selected.length}</strong> sélectionné(s) <button type="button" onClick={() => setSelected([])}>Effacer</button></> : `${visibleDocuments.length} résultat(s)`}</span>
        </div>

        {visibleDocuments.length ? (
          <div className={`vault-document-grid ${compact ? "is-compact" : ""}`}>
            {visibleDocuments.map((document) => (
              <article className={`vault-document-card ${selected.includes(document.id) ? "is-selected" : ""}`} key={document.id}>
                <label className="vault-card-check"><input type="checkbox" checked={selected.includes(document.id)} onChange={() => toggleSelected(document.id)} aria-label={`Sélectionner ${document.title}`}/><span/></label>
                <div className={`vault-file-art file-${document.document_type}`} aria-hidden="true"><span>{document.document_type === "invoice" ? "FAC" : document.document_type === "quote" ? "DEV" : document.document_type === "contract" ? "CTR" : document.document_type === "receipt" ? "REC" : "DOC"}</span><i/></div>
                <div className="vault-document-copy"><span className="vault-document-type">{typeLabels[document.document_type] ?? "Document"}</span><h3>{document.title}</h3><p>Modifié le {formatDate(document.updated_at)}</p></div>
                <div className="vault-card-footer"><span className="vault-status-dot"/> <span>Dans le coffre</span><Link href={`/app/${organizationId}/files/${document.id}`}>Consulter <span aria-hidden="true">↗</span></Link></div>
              </article>
            ))}
          </div>
        ) : <div className="vault-empty-state"><span>⌕</span><h3>{documents.length ? "Aucun résultat." : "Votre coffre est prêt."}</h3><p>{documents.length ? "Essayez un autre terme ou une autre catégorie." : "Ajoutez un premier document pour commencer votre archive privée."}</p>{query || category !== "all" ? <button type="button" onClick={() => { setQuery(""); setCategory("all"); }}>Réinitialiser les filtres</button> : null}</div>}
      </section>

      {canEditFiles && <dialog className="vault-upload-dialog" ref={dialogRef} onClick={(event) => { if (event.target === dialogRef.current) closeUpload(); }}>
        <div className="vault-dialog-head"><div><p className="eyebrow">COFFRE PRIVÉ / NOUVEAU</p><h2>Ajouter un document</h2><p>Le fichier sera conservé dans l’espace sécurisé de votre organisation.</p></div><button type="button" onClick={closeUpload} aria-label="Fermer">×</button></div>
        <UploadDocumentForm organizationId={organizationId} onSuccess={uploaded}/>
      </dialog>}

      {toast && <div className="vault-toast" role="status"><span className="vault-toast-burst" aria-hidden="true"><i/><i/><i/><i/><i/><i/><b>✓</b></span><span>{toast}</span></div>}
    </div>
  );
}
