"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./stamp-studio.module.css";
import { PdfStampPlacementEditor } from "./pdf-stamp-placement-editor";
import { StampDesigner } from "./stamp-designer";
import { applyStampToPdfAction, archiveStampAssetAction, saveStampAssetAction, type ApplyStampToPdfState } from "./actions";
import { uploadDocumentAction, type UploadDocumentState } from "@/app/app/[organizationId]/files/actions";

export function StampStudio({ organizationId, organizationName, savedStamps, pdfDocuments }: { organizationId: string; organizationName: string; savedStamps: Array<{ id: string; name: string; url: string; mimeType: string; createdAt: string }>; pdfDocuments: Array<{ id: string; title: string; versionId: string; versionNumber: number; filename: string }> }) {
  const router = useRouter();
  const [applyState, applyAction, applyPending] = useActionState<ApplyStampToPdfState, FormData>(applyStampToPdfAction, {});
  const [uploadState, uploadAction, uploadPending] = useActionState<UploadDocumentState, FormData>(uploadDocumentAction, {});
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => { if (applyState.success) router.refresh(); }, [applyState.success, router]);
  useEffect(() => { if (uploadState.documentId) router.refresh(); }, [uploadState.documentId, router]);

  const saveToLibrary = useCallback(async (file: File, name: string) => {
    const formData = new FormData();
    formData.set("organizationId", organizationId);
    formData.set("name", name.trim().slice(0, 120) || "Tampon sans nom");
    formData.set("file", file);
    try {
      const result = await saveStampAssetAction(formData);
      if (result.success) router.refresh();
      return result;
    } catch {
      return { error: "L’enregistrement a échoué. Vérifiez votre connexion et réessayez." };
    }
  }, [organizationId, router]);

  async function archiveStamp(stampId: string) {
    if (archivingId || !window.confirm("Archiver ce cachet ? Il sera retiré de la bibliothèque active, sans supprimer le fichier historique.")) return;
    setArchivingId(stampId);
    const formData = new FormData();
    formData.set("organizationId", organizationId);
    formData.set("stampId", stampId);
    try {
      const result = await archiveStampAssetAction(formData);
      setMessage(result.success ?? result.error ?? "Archivage terminé.");
      if (result.success) router.refresh();
    } catch {
      setMessage("L’archivage a échoué. Réessayez.");
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <div className={styles.studio}>
      <StampDesigner organizationName={organizationName} draftKey={`pactora:stamp-draft:${organizationId}`} onSaveToLibrary={saveToLibrary} />
      <section className={styles.library} aria-label="Bibliothèque privée de cachets">
        <div className={styles.previewHeader}><div><span className={styles.kicker}>ESPACE ORGANISATION</span><h2>Ma bibliothèque</h2></div><span className={styles.step}>{savedStamps.length} / 50</span></div>
        {savedStamps.length ? <div className={styles.libraryGrid}>{savedStamps.map((stamp) => <article className={styles.libraryItem} key={stamp.id}><img src={stamp.url} alt={stamp.name} /><div><strong>{stamp.name}</strong><small>Fichier privé de l’organisation</small><button type="button" className={styles.archiveButton} disabled={archivingId !== null} onClick={() => archiveStamp(stamp.id)}>{archivingId === stamp.id ? "Archivage…" : "Archiver"}</button></div></article>)}</div> : <p className={styles.emptyLibrary}>Aucun cachet enregistré. Créez un cachet puis enregistrez-le ici.</p>}
        {message ? <p className={styles.message} role="status">{message}</p> : null}
      </section>

      <section className={styles.applyPanel} aria-label="Application d’un cachet sur un PDF">
        <div className={styles.previewHeader}>
          <div><span className={styles.kicker}>PRODUCTION DOCUMENTAIRE</span><h2>Apposer sur un PDF</h2></div>
          <div className={styles.pdfPageControls}>
            <Link className={styles.secondaryButton} href={`/app/${organizationId}/files#document-upload`}>Importer un PDF</Link>
            <span className={styles.step}>NOUVELLE VERSION</span>
          </div>
        </div>
        <form action={uploadAction} className={styles.applyForm} encType="multipart/form-data">
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="documentType" value="other" />
          <div className={styles.pdfEditorControls}>
            <label className={styles.field}>Nom du PDF
              <input name="title" required minLength={1} maxLength={200} placeholder="Ex. Facture à cacheter" />
            </label>
            <label className={styles.field}>Choisir un PDF à importer
              <input name="file" type="file" accept="application/pdf,.pdf" required />
            </label>
            <button type="submit" className={styles.secondaryButton} disabled={uploadPending}>
              {uploadPending ? "Importation sécurisée…" : "Importer le PDF dans le coffre"}
            </button>
          </div>
          {uploadState.error ? <p className={styles.message} role="alert">{uploadState.error}</p> : null}
          {uploadState.success ? <p className={styles.message} role="status">{uploadState.success} Sélectionnez ensuite le PDF dans la liste ci-dessous.</p> : null}
        </form>
        {pdfDocuments.length && savedStamps.length ? (
          <form action={applyAction} className={styles.applyForm}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <PdfStampPlacementEditor organizationId={organizationId} documents={pdfDocuments} stamps={savedStamps} />
            <p className={styles.disclaimer}>Les coordonnées et dimensions sont normalisées de 0 à 1, depuis le coin supérieur gauche de la page affichée. Le PDF source reste intact ; Pactora crée une nouvelle version avec empreinte SHA-256. Cette opération ajoute un cachet graphique, pas une signature électronique ni une certification.</p>
            {applyState.error ? <p className={styles.message} role="alert">{applyState.error}</p> : null}
            {applyState.success ? <p className={styles.message} role="status">{applyState.success}</p> : null}
            <button type="submit" className={styles.primaryButton} disabled={applyPending}>{applyPending ? "Traitement du PDF…" : "Appliquer le cachet et créer une version"}</button>
          </form>
        ) : <p className={styles.emptyLibrary}>{!savedStamps.length ? "Enregistrez d’abord un cachet PNG dans votre bibliothèque." : "Aucune version PDF active n’est disponible dans le coffre documentaire."}</p>}
      </section>
    </div>
  );
}
