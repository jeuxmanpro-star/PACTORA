"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { DocxEditorViewer, useDocxEditor } from "@extend-ai/react-docx";
import { saveDocumentVersionAction, uploadDocumentAction } from "../files/actions";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MAX_DOCX_BYTES = 25 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg"]);

type InitialVersion = { documentId: string; versionId: string; filename: string } | null;

export function WordStudio({ organizationId, initialVersion, canEdit, historicalVersion = false }: { organizationId: string; initialVersion: InitialVersion; canEdit: boolean; historicalVersion?: boolean }) {
  const editor = useDocxEditor({ useWorker: true, initialFileName: "document-pactora.docx" });
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("Créez un document ou importez un fichier .docx.");
  const [savedDocumentId, setSavedDocumentId] = useState<string | null>(initialVersion?.documentId ?? null);
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(initialVersion?.documentId ?? null);
  const [editingVersionId, setEditingVersionId] = useState<string | null>(initialVersion?.versionId ?? null);
  const [loadingInitialVersion, setLoadingInitialVersion] = useState(Boolean(initialVersion));
  const [initialLoadFailed, setInitialLoadFailed] = useState(false);
  const [libraryAssets, setLibraryAssets] = useState<Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; url: string | null }>>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState("");

  const initialDocumentId = initialVersion?.documentId ?? null;
  const initialVersionId = initialVersion?.versionId ?? null;
  const initialFilename = initialVersion?.filename ?? null;

  useEffect(() => {
    if (!initialDocumentId || !initialVersionId || !initialFilename) {
      setEditingDocumentId(null);
      setEditingVersionId(null);
      setSavedDocumentId(null);
      setLoadingInitialVersion(false);
      setInitialLoadFailed(false);
      editorRef.current.newDocument();
      return;
    }
    const version = {
      documentId: initialDocumentId,
      versionId: initialVersionId,
      filename: initialFilename,
    };
    setEditingDocumentId(version.documentId);
    setEditingVersionId(version.versionId);
    setSavedDocumentId(version.documentId);
    setLoadingInitialVersion(true);
    setInitialLoadFailed(false);
    let active = true;
    async function loadSavedVersion() {
      setNotice("Chargement du document depuis le coffre privé…");
      try {
        const response = await fetch(
          `/api/organizations/${organizationId}/documents/${version.documentId}/versions/${version.versionId}/content`,
          { credentials: "same-origin", cache: "no-store" },
        );
        if (!response.ok) throw new Error("Le téléchargement sécurisé de cette version a échoué.");
        const blob = await response.blob();
        if (blob.size === 0 || blob.size > MAX_DOCX_BYTES) {
          throw new Error("Le document est vide ou dépasse la limite de 25 Mo.");
        }
        await editorRef.current.importDocxFile(new File([blob], version.filename, { type: DOCX_MIME }));
        if (active) {
          setNotice(`Version ouverte depuis le coffre : ${version.filename}`);
          setLoadingInitialVersion(false);
          setInitialLoadFailed(false);
        }
      } catch (error) {
        if (active) {
          setNotice(error instanceof Error ? error.message : "Impossible d’ouvrir cette version Word.");
          setLoadingInitialVersion(false);
          setInitialLoadFailed(true);
        }
      }
    }
    void loadSavedVersion();
    return () => { active = false; };
  }, [initialDocumentId, initialVersionId, initialFilename, organizationId]);

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".docx")) {
      setNotice("Seuls les fichiers Word .docx sont acceptés pour l’édition.");
      return;
    }
    if (file.size > MAX_DOCX_BYTES) {
      setNotice("Le document dépasse la limite de 25 Mo.");
      return;
    }
    setSavedDocumentId(null);
    setEditingDocumentId(null);
    setLoadingInitialVersion(false);
    setInitialLoadFailed(false);
    setEditingVersionId(null);
    setNotice("Import du document Word en cours…");
    try {
      await editor.importDocxFile(file);
      setNotice("Import terminé. Vérifiez le message du moteur si le fichier n’a pas pu être ouvert.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "L’import du document a échoué.");
    }
  }

  async function insertImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!SUPPORTED_IMAGE_TYPES.has(file.type) || file.size > 10 * 1024 * 1024) {
      setNotice("Choisissez une image PNG ou JPEG de 10 Mo maximum.");
      return;
    }
    try {
      await editor.insertImageFile(file);
      setNotice("Image ajoutée au document.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "L’insertion de l’image a échoué.");
    }
  }

  const loadLibraryAssets = useCallback(async () => {
    setLibraryLoading(true);
    setLibraryError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json() as { error?: string; assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; url: string | null }> };
      if (!response.ok) throw new Error(result.error || "Impossible de charger la bibliothèque.");
      setLibraryAssets((result.assets ?? []).filter((asset) => SUPPORTED_IMAGE_TYPES.has(asset.mimeType) && asset.url));
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : "Chargement de la bibliothèque impossible.");
    } finally {
      setLibraryLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    if (canEdit && !historicalVersion) void loadLibraryAssets();
  }, [canEdit, historicalVersion, loadLibraryAssets]);

  async function insertLibraryAsset(asset: (typeof libraryAssets)[number]) {
    if (!asset.url) return;
    if (asset.sizeBytes > 10 * 1024 * 1024) {
      setLibraryError("Cette ressource dépasse la limite de 10 Mo de l’éditeur Word.");
      return;
    }
    try {
      const response = await fetch(asset.url, { credentials: "same-origin" });
      if (!response.ok) throw new Error("Téléchargement de la ressource impossible.");
      const blob = await response.blob();
      if (!SUPPORTED_IMAGE_TYPES.has(blob.type) || blob.size < 1 || blob.size > 10 * 1024 * 1024) {
        throw new Error("Format ou taille non pris en charge par l’éditeur Word.");
      }
      const extension = blob.type === "image/jpeg" ? "jpg" : "png";
      await editor.insertImageFile(new File([blob], asset.name.replace(/[\\/:*?"<>|]+/g, "-") + "." + extension, { type: blob.type }));
      setLibraryError("");
      setNotice("« " + asset.name + " » inséré depuis la bibliothèque commune.");
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : "Insertion impossible.");
    }
  }

  async function saveToVault() {
    setSaving(true);
    try {
      const bytes = await editor.getDocxBytes();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_DOCX_BYTES) {
        setNotice("Le document Word est vide ou dépasse la limite de 25 Mo.");
        return;
      }
      const rawName = (editor.fileName || initialVersion?.filename || "document-pactora.docx").replace(/\.docx$/i, "");
      const safeBase = rawName.replace(/[\\/:*?"<>|]+/g, "-").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180) || "document-pactora";
      const file = new File([new Uint8Array(bytes)], safeBase + ".docx", { type: DOCX_MIME });
      const formData = new FormData();
      formData.set("organizationId", organizationId);
      formData.set("file", file);
      if (editingDocumentId) {
        formData.set("documentId", editingDocumentId);
        if (editingVersionId) formData.set("expectedVersionId", editingVersionId);
        const result = await saveDocumentVersionAction({}, formData);
        if (result.error) { setNotice(result.error); return; }
        setEditingVersionId(result.versionId ?? editingVersionId);
        setSavedDocumentId(editingDocumentId);
        setNotice(result.success ?? "Nouvelle version enregistrée dans le coffre.");
      } else {
        formData.set("title", safeBase);
        formData.set("documentType", "other");
        const result = await uploadDocumentAction({}, formData);
        if (result.error) { setNotice(result.error); return; }
        setEditingDocumentId(result.documentId ?? null);
        setEditingVersionId(result.versionId ?? null);
        setSavedDocumentId(result.documentId ?? null);
        setNotice(result.success ?? "Document enregistré dans le coffre privé.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "L’enregistrement dans le coffre a échoué.");
    } finally {
      setSaving(false);
    }
  }

  async function exportDocument() {
    setSaving(true);
    try {
      const bytes = await editor.getDocxBytes();
      const blob = new Blob([new Uint8Array(bytes)], { type: DOCX_MIME });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const safeName = (editor.fileName || "document").replace(/\.docx$/i, "").replace(/[\\/:*?"<>|]+/g, "-");
      anchor.href = url;
      anchor.download = `${safeName || "document"}-PACTORA.docx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setNotice("Document Word exporté. Réimportez-le dans le coffre privé pour le conserver dans PACTORA.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "L’export Word a échoué.");
    } finally {
      setSaving(false);
    }
  }

  function startNewDocument() {
    setSavedDocumentId(null);
    setEditingDocumentId(null);
    setEditingVersionId(null);
    setLoadingInitialVersion(false);
    setInitialLoadFailed(false);
    editor.newDocument();
    setNotice("Nouveau document prêt.");
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="file-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="font-semibold">Studio Word PACTORA</h2>
          <p className="mt-1 text-sm">Éditeur paginé DOCX avec mise en forme, tableaux, images, commentaires et révisions.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && <button className="quiet-button" type="button" onClick={startNewDocument}>Nouveau</button>}
          {canEdit && <button className="quiet-button" type="button" onClick={() => fileInputRef.current?.click()} disabled={editor.isImporting}>Importer .docx</button>}
          <button className="quiet-button" type="button" onClick={() => void saveToVault()} disabled={!canEdit || saving || loadingInitialVersion || initialLoadFailed || Boolean(editor.viewOnlyReason)}>{loadingInitialVersion ? "Chargement…" : saving ? "Enregistrement…" : editingDocumentId ? "Enregistrer une nouvelle version" : "Enregistrer au coffre"}</button>
          <button className="button-primary" type="button" onClick={() => void exportDocument()} disabled={!canEdit || saving || loadingInitialVersion || initialLoadFailed || Boolean(editor.viewOnlyReason)}>
            {saving ? "Export…" : "Exporter Word"}
          </button>
        </div>
        <input ref={fileInputRef} className="sr-only" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void importFile(event)} />
      </div>

      {canEdit && <div className="file-card flex flex-wrap items-center gap-2 p-3" aria-label="Barre de mise en forme">
        <button className="quiet-button" type="button" onClick={editor.undo} disabled={!editor.canUndo} aria-label="Annuler">↶</button>
        <button className="quiet-button" type="button" onClick={editor.redo} disabled={!editor.canRedo} aria-label="Rétablir">↷</button>
        <span className="mx-1 h-6 border-l" aria-hidden="true" />
        <button className="quiet-button font-bold" type="button" onClick={editor.toggleBold} aria-label="Gras">G</button>
        <button className="quiet-button italic" type="button" onClick={editor.toggleItalic} aria-label="Italique">I</button>
        <button className="quiet-button underline" type="button" onClick={editor.toggleUnderline} aria-label="Souligné">S</button>
        <button className="quiet-button line-through" type="button" onClick={editor.toggleStrike} aria-label="Barré">abc</button>
        <select className="rounded-lg border px-2 py-2 text-sm" aria-label="Police" defaultValue="Arial" onChange={(event) => editor.setFontFamily(event.target.value)}>
          {["Arial", "Aptos", "Calibri", "Cambria", "Georgia", "Times New Roman", "Courier New"].map((font) => <option key={font} value={font}>{font}</option>)}
        </select>
        <select className="rounded-lg border px-2 py-2 text-sm" aria-label="Taille de police" defaultValue="12" onChange={(event) => editor.setFontSize(Number(event.target.value))}>
          {[8,9,10,11,12,14,16,18,20,24,28,32,36,48,72].map((size) => <option key={size} value={size}>{size} pt</option>)}
        </select>
        <select className="rounded-lg border px-2 py-2 text-sm" aria-label="Style de titre" defaultValue="" onChange={(event) => editor.setHeading(event.target.value ? Number(event.target.value) as 1|2|3|4|5|6 : undefined)}>
          <option value="">Texte normal</option>
          <option value="1">Titre 1</option>
          <option value="2">Titre 2</option>
          <option value="3">Titre 3</option>
          <option value="4">Titre 4</option>
        </select>
        <button className="quiet-button" type="button" onClick={() => editor.setAlignment("left")} aria-label="Aligner à gauche">☰</button>
        <button className="quiet-button" type="button" onClick={() => editor.setAlignment("center")} aria-label="Centrer">≡</button>
        <button className="quiet-button" type="button" onClick={() => editor.setAlignment("right")} aria-label="Aligner à droite">☷</button>
        <button className="quiet-button" type="button" onClick={() => editor.toggleList("unordered")} aria-label="Liste à puces">• Liste</button>
        <button className="quiet-button" type="button" onClick={() => editor.toggleList("ordered")} aria-label="Liste numérotée">1. Liste</button>
        <button className="quiet-button" type="button" onClick={editor.insertTable}>Insérer un tableau</button>
        <button className="quiet-button" type="button" onClick={() => imageInputRef.current?.click()}>Insérer une image</button>
        <input ref={imageInputRef} className="sr-only" type="file" accept="image/*" onChange={(event) => void insertImage(event)} />
        <button className="quiet-button" type="button" onClick={editor.toggleShowTrackedChanges}>Révisions</button>
        <button className="quiet-button" type="button" onClick={editor.toggleShowComments}>Commentaires</button>
      </div>}

      {canEdit && !historicalVersion && <section className="file-card space-y-3 p-3" aria-label="Ressources communes">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><strong className="text-sm">Bibliothèque commune</strong><p className="text-xs opacity-70">Insérez dans Word les logos, signatures, cachets et images de votre organisation.</p></div>
          <button className="quiet-button" type="button" onClick={() => void loadLibraryAssets()} disabled={libraryLoading}>{libraryLoading ? "Chargement…" : "Actualiser les ressources"}</button>
        </div>
        {libraryError ? <p className="text-xs text-red-600" role="alert">{libraryError}</p> : null}
        {libraryAssets.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{libraryAssets.map((asset) => <div key={asset.id} className="flex min-w-0 items-center gap-2 rounded-lg border p-2">
          {asset.url ? <img src={asset.url} alt="" className="h-11 w-11 shrink-0 rounded bg-white object-contain" /> : null}
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{asset.name}</p><p className="text-[11px] opacity-70">{asset.category} · {(asset.sizeBytes / 1024).toFixed(0)} Ko</p></div>
          <button className="quiet-button" type="button" disabled={!asset.url} onClick={() => void insertLibraryAsset(asset)}>Insérer</button>
        </div>)}</div> : <p className="text-xs opacity-70">Les ressources de votre organisation apparaîtront ici automatiquement.</p>}
      </section>}

      {!canEdit && !historicalVersion && <p className="team-governance-note">Accès en lecture seule : votre rôle ne permet pas de modifier ou d’enregistrer ce document.</p>}
      {historicalVersion && initialVersion && <p className="team-governance-note">Vous consultez une ancienne version immuable. Pour la modifier, revenez à l’historique du coffre et restaurez-la comme nouvelle version. <Link className="file-open" href={`/app/${organizationId}/files/${initialVersion.documentId}`}>Ouvrir l’historique et restaurer ↗</Link></p>}
      {initialLoadFailed && <p className="auth-error" role="alert">Le document n’a pas été chargé. Rechargez cette page avant de tenter une modification.</p>}
      {editingDocumentId && <p className="team-governance-note">Document lié au coffre · {editingVersionId ? "version chargée : " + editingVersionId.slice(0, 8) : "nouvelle version à créer"}. Chaque enregistrement ajoute une version sans écraser les précédentes.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div><p role="status" aria-live="polite">{notice}</p>{savedDocumentId && <Link className="file-open" href={`/app/${organizationId}/files/${savedDocumentId}`}>Ouvrir dans le coffre ↗</Link>}</div>
        <p className="opacity-70">{editor.totalPages} page(s) · {editor.status}</p>
      </div>
      {editor.importError ? <p className="auth-error" role="alert">{editor.importError.message}</p> : null}
      {editor.viewOnlyReason ? <p className="team-governance-note">{editor.viewOnlyReason}</p> : null}
      <div className="file-card min-h-[720px] overflow-auto p-2 md:p-4">
        <DocxEditorViewer
          editor={editor}
          mode={canEdit ? "edit" : "read-only"}
          defaultZoom="fit-width"
          className="min-h-[680px] w-full"
        />
      </div>
      <p className="text-xs opacity-70">
        Confidentialité : le document est chargé depuis le coffre par un téléchargement authentifié. Les modifications sont enregistrées comme nouvelles versions immuables ; les versions précédentes restent disponibles.
      </p>
    </section>
  );
}
