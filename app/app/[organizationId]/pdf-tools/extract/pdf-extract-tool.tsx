"use client";

import { useState } from "react";

export function PdfExtractTool({ organizationId }: { organizationId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState("1-3");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function extract() {
    if (!file || !pages.trim() || busy) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("pages", pages);
      const response = await fetch(`/api/organizations/${organizationId}/pdf/extract`, { method: "POST", body });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === "string" ? payload.error : "L'extraction a échoué.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "pactora-pages-extraites.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("Extraction terminée. Le nouveau PDF a été téléchargé.");
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Extraire des pages</h2></div></div>
      <p>Créez un nouveau PDF à partir des pages choisies. Exemple : <strong>1-3,5,7-9</strong>. Les pages seront conservées dans l’ordre croissant.</p>
      <label className="field-label" htmlFor="pdf-extract-file">Document PDF</label>
      <input id="pdf-extract-file" type="file" accept="application/pdf,.pdf" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setMessage(""); }} className="form-input" />
      <label className="field-label" htmlFor="pdf-extract-pages">Pages à extraire</label>
      <input id="pdf-extract-pages" type="text" value={pages} onChange={(event) => setPages(event.target.value)} placeholder="Ex. : 1-3,5,7-9" className="form-input" />
      <p className="team-governance-note">PDF de 30 Mo maximum · 500 pages maximum.</p>
      <div className="workspace-actions">
        <button type="button" className="primary-button" disabled={!file || !pages.trim() || busy} onClick={extract}>
          {busy ? "Extraction en cours…" : "Extraire et télécharger"}
        </button>
        <button type="button" className="quiet-button" disabled={busy} onClick={() => { setFile(null); setPages("1-3"); setMessage(""); }}>Réinitialiser</button>
      </div>
      {message && <p role="status" aria-live="polite" className={error ? "auth-error" : "team-governance-note"}>{message}</p>}
    </section>
  );
}
