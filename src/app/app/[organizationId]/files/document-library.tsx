"use client";

import Link from "next/link";
import { useMemo, useState, useActionState } from "react";
import { documentMatchesSearch } from "@/lib/document-metadata";
import { DocumentLifecycleActions } from "./document-lifecycle-actions";
import { updateDocumentMetadataAction, type DocumentMetadataState } from "./metadata-actions";
import styles from "./document-library.module.css";

type DocumentItem = {
  id: string;
  title: string;
  document_type: string;
  status: string;
  updated_at: string;
  created_by: string;
  archived_at: string | null;
  folder_name: string | null;
  reference_code: string | null;
  tags: string[];
  canChange: boolean;
};

function MetadataEditor({ organizationId, document }: { organizationId: string; document: DocumentItem }) {
  const [state, formAction, pending] = useActionState(updateDocumentMetadataAction, {} as DocumentMetadataState);
  return (
    <details className={styles.editor}>
      <summary>Classer / modifier les étiquettes</summary>
      <form action={formAction} className={styles.editorForm}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="documentId" value={document.id} />
        <label>Dossier
          <input name="folderName" maxLength={80} defaultValue={document.folder_name ?? ""} placeholder="Ex. Clients, RH, Comptabilité" />
        </label>
        <label>Référence interne
          <input name="referenceCode" maxLength={64} defaultValue={document.reference_code ?? ""} placeholder="Ex. CTR-2026-014" />
        </label>
        <label>Étiquettes (séparées par des virgules)
          <input name="tags" defaultValue={document.tags.join(", ")} placeholder="urgent, à signer, client" />
        </label>
        <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le classement"}</button>
        {state.error && <p role="alert">{state.error}</p>}
        {state.success && <p role="status">{state.success}</p>}
      </form>
    </details>
  );
}

export function DocumentLibrary({ organizationId, documents }: { organizationId: string; documents: DocumentItem[] }) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [folder, setFolder] = useState("all");
  const [status, setStatus] = useState("active");

  const folders = useMemo(() => [...new Set(documents.map((item) => item.folder_name).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b, "fr")), [documents]);
  const types = useMemo(() => [...new Set(documents.map((item) => item.document_type))].sort(), [documents]);
  const filtered = useMemo(() => documents.filter((item) => {
    if (status !== "all" && item.status !== status) return false;
    if (type !== "all" && item.document_type !== type) return false;
    if (folder !== "all" && item.folder_name !== folder) return false;
    return documentMatchesSearch({
      title: item.title,
      documentType: item.document_type,
      folderName: item.folder_name,
      referenceCode: item.reference_code,
      tags: item.tags ?? [],
    }, query);
  }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()), [documents, folder, query, status, type]);

  const activeCount = documents.filter((item) => item.status === "active").length;
  const archivedCount = documents.length - activeCount;

  return (
    <section className={styles.library}>
      <div className={styles.metrics}>
        <div><span>Documents actifs</span><strong>{activeCount}</strong></div>
        <div><span>Documents archivés</span><strong>{archivedCount}</strong></div>
        <div><span>Résultats affichés</span><strong>{filtered.length}</strong></div>
      </div>
      <div className={styles.toolbar}>
        <label className={styles.search}>Recherche
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Titre, référence, dossier, type, étiquette…" />
        </label>
        <label>Type
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="all">Tous les types</option>
            {types.map((value) => <option key={value} value={value}>{value.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <label>Dossier
          <select value={folder} onChange={(event) => setFolder(event.target.value)}>
            <option value="all">Tous les dossiers</option>
            {folders.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label>État
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="active">Actifs</option>
            <option value="archived">Archivés</option>
            <option value="all">Tous</option>
          </select>
        </label>
      </div>
      {filtered.length ? <div className={styles.grid}>
        {filtered.map((document) => (
          <article className={styles.card} key={document.id}>
            <div className={styles.cardTop}>
              <span className={styles.fileType}>{document.document_type.replaceAll("_", " ")}</span>
              <span className={document.status === "archived" ? styles.archived : styles.active}>{document.status === "archived" ? "Archivé" : "Actif"}</span>
            </div>
            <h3>{document.title}</h3>
            <p className={styles.meta}>{document.folder_name ?? "Sans dossier"} · {new Date(document.updated_at).toLocaleDateString("fr-FR")}</p>
            {document.reference_code && <p className={styles.reference}>Réf. {document.reference_code}</p>}
            {document.tags.length > 0 && <div className={styles.tags}>{document.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
            <div className={styles.actions}>
              <Link href={`/app/${organizationId}/files/${document.id}`}>Consulter le document</Link>
              {document.canChange && <DocumentLifecycleActions organizationId={organizationId} documentId={document.id} archived={document.status === "archived"} />}
            </div>
            {document.canChange && <MetadataEditor organizationId={organizationId} document={document} />}
          </article>
        ))}
      </div> : <div className={styles.empty}><h3>Aucun document correspondant</h3><p>Modifiez la recherche ou les filtres, ou changez l’état sélectionné.</p></div>}
    </section>
  );
}
