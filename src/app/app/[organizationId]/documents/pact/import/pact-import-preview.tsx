"use client";

import Link from "next/link";
import { useState } from "react";

type Preview = {
  title: string;
  kind: string;
  locale: string;
  currency: string | null;
  createdAt: string;
  pageCount: number;
  elementCount: number;
  assetCount: number;
  warnings: string[];
  formatVersion: number;
  diagnostics: Array<{ code: string; path: string; message: string; severity: "error" | "warning" }>;
};

type SaveResult = {
  success?: boolean;
  documentId?: string;
  title?: string;
  message?: string;
  error?: string;
};

export function PactImportPreview({ organizationId }: { organizationId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedDocumentId, setSavedDocumentId] = useState("");
  const [savedMessage, setSavedMessage] = useState("");

  function chooseFile(nextFile: File | null) {
    setFile(nextFile);
    setPreview(null);
    setError("");
    setSavedDocumentId("");
    setSavedMessage("");
  }

  async function validateFile() {
    if (!file || loading || saving) return;
    setLoading(true);
    setError("");
    setPreview(null);
    setSavedDocumentId("");
    setSavedMessage("");
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(
        `/api/organizations/${organizationId}/documents/pact/import`,
        { method: "POST", body, credentials: "same-origin" },
      );
      const result = await response.json() as { preview?: Preview; error?: string };
      if (!response.ok || !result.preview) {
        throw new Error(result.error ?? "La vérification du fichier a échoué.");
      }
      setPreview(result.preview);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue pendant la vérification.");
    } finally {
      setLoading(false);
    }
  }

  async function savePackage() {
    if (!file || !preview || saving || savedDocumentId) return;
    setSaving(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(
        `/api/organizations/${organizationId}/documents/pact/import/save`,
        { method: "POST", body, credentials: "same-origin" },
      );
      const result = await response.json() as SaveResult;
      if (!response.ok || !result.success || !result.documentId) {
        throw new Error(result.error ?? "L'enregistrement du paquet a échoué.");
      }
      setSavedDocumentId(result.documentId);
      setSavedMessage(result.message ?? "Le paquet a été importé dans le coffre privé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue pendant l'enregistrement.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="pact-import-title">
      <div className="panel-header">
        <div>
          <p className="eyebrow">FORMAT NATIF PACTORA</p>
          <h1 id="pact-import-title">Importer un fichier .pact</h1>
          <p>Vérifiez le paquet, examinez son contenu, puis ajoutez le fichier original au coffre privé de votre organisation.</p>
        </div>
      </div>

      <div className="form-stack">
        <label htmlFor="pact-file">Fichier à importer</label>
        <input
          id="pact-file"
          type="file"
          accept=".pact,application/vnd.pactora.document"
          onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
          disabled={loading || saving}
        />
        <p className="muted">Taille maximale : 50 Mio. Le paquet est contrôlé avant tout enregistrement.</p>
        <button className="primary-button" type="button" onClick={validateFile} disabled={!file || loading || saving}>
          {loading ? "Vérification du paquet…" : "Vérifier et afficher l’aperçu"}
        </button>
      </div>

      {error ? <p role="alert" className="form-error">{error}</p> : null}

      {preview ? (
        <div className="card" aria-live="polite">
          <p className="eyebrow">APERÇU VALIDÉ</p>
          <h2>{preview.title}</h2>
          <dl className="detail-grid">
            <div><dt>Type</dt><dd>{preview.kind}</dd></div>
            <div><dt>Langue</dt><dd>{preview.locale}</dd></div>
            <div><dt>Devise</dt><dd>{preview.currency ?? "Non définie"}</dd></div>
            <div><dt>Pages</dt><dd>{preview.pageCount}</dd></div>
            <div><dt>Éléments</dt><dd>{preview.elementCount}</dd></div>
            <div><dt>Images référencées</dt><dd>{preview.assetCount}</dd></div>
            <div><dt>Version du format</dt><dd>.PACT v{preview.formatVersion}</dd></div>
          </dl>

          {preview.diagnostics.length ? (
            <div className="notice" role="status">
              <strong>Diagnostic du manifeste</strong>
              <ul>{preview.diagnostics.map((issue, index) => <li key={issue.code + issue.path + index}>{issue.path} — {issue.message}</li>)}</ul>
            </div>
          ) : null}

          {preview.warnings.length ? (
            <div className="notice" role="status">
              <strong>Points à examiner</strong>
              <ul>{preview.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
            </div>
          ) : (
            <p className="success-text">Structure, ressources et intégrité du paquet vérifiées.</p>
          )}

          <p className="muted">
            L’import conserve le fichier .pact original et ses ressources dans le coffre privé.
            Vous pourrez ensuite ouvrir le document dans le Studio natif pour modifier ses éléments.
          </p>

          {savedDocumentId ? (
            <div className="notice" role="status">
              <strong>Importation terminée</strong>
              <p>{savedMessage}</p>
              <Link className="quiet-button" href={`/app/${organizationId}/files/${savedDocumentId}`}>
                Consulter le document importé
              </Link>
              <Link className="quiet-button" href={`/app/${organizationId}/files`}>
                Retour au coffre privé
              </Link>
            </div>
          ) : (
            <button className="primary-button" type="button" onClick={savePackage} disabled={saving || loading}>
              {saving ? "Enregistrement sécurisé…" : "Importer dans le coffre privé"}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
