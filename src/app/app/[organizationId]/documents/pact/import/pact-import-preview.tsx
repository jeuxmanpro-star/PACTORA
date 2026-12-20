"use client";

import { useState } from "react";

type Preview = {
  title: string; kind: string; locale: string; currency: string | null;
  createdAt: string; pageCount: number; elementCount: number; assetCount: number; warnings: string[];
};

export function PactImportPreview({ organizationId }: { organizationId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");

  async function validateFile() {
    if (!file || loading) return;
    setLoading(true); setError(""); setPreview(null); setSaved("");
    try {
      const body = new FormData(); body.set("file", file);
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/import`, {
        method: "POST", body, credentials: "same-origin",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Validation impossible.");
      setPreview(result.preview as Preview);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally { setLoading(false); }
  }

  async function savePackage() {
    if (!file || !preview || saving || saved) return;
    setSaving(true); setError("");
    try {
      const body = new FormData(); body.set("file", file);
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/import/save`, {
        method: "POST", body, credentials: "same-origin",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Enregistrement impossible.");
      setSaved(result.message ?? "Fichier importé dans le coffre privé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enregistrement impossible.");
    } finally { setSaving(false); }
  }

  return (
    <section className="panel" aria-labelledby="pact-import-title">
      <div className="panel-header"><div>
        <p className="eyebrow">FORMAT NATIF PACTORA</p>
        <h1 id="pact-import-title">Importer un fichier .pact</h1>
        <p>Vérifiez la structure et l’intégrité du paquet avant de l’ajouter au coffre privé de votre organisation.</p>
      </div></div>
      <div className="form-stack">
        <label htmlFor="pact-file">Fichier à importer</label>
        <input id="pact-file" type="file" accept=".pact,application/vnd.pactora.document"
          onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); setError(""); setSaved(""); }} />
        <p className="muted">Taille maximale : 50 Mio. Le fichier est validé avant son enregistrement.</p>
        <button className="primary-button" type="button" onClick={validateFile} disabled={!file || loading}>
          {loading ? "Vérification…" : "Vérifier le fichier"}
        </button>
      </div>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {preview ? <div className="card" aria-live="polite">
        <p className="eyebrow">APERÇU VALIDÉ</p><h2>{preview.title}</h2>
        <dl className="detail-grid">
          <div><dt>Type</dt><dd>{preview.kind}</dd></div><div><dt>Langue</dt><dd>{preview.locale}</dd></div>
          <div><dt>Devise</dt><dd>{preview.currency ?? "Non définie"}</dd></div><div><dt>Pages</dt><dd>{preview.pageCount}</dd></div>
          <div><dt>Éléments</dt><dd>{preview.elementCount}</dd></div><div><dt>Images</dt><dd>{preview.assetCount}</dd></div>
        </dl>
        {preview.warnings.length ? <div className="notice" role="status"><strong>Points à examiner</strong><ul>{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div> : <p className="success-text">Structure et intégrité vérifiées.</p>}
        <button className="primary-button" type="button" onClick={savePackage} disabled={saving || Boolean(saved)}>
          {saving ? "Enregistrement sécurisé…" : saved ? "Fichier importé" : "Importer dans mon coffre privé"}
        </button>
        {saved ? <p className="success-text" role="status">{saved}</p> : null}
      </div> : null}
    </section>
  );
}
