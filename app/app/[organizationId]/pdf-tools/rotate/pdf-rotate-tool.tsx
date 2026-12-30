"use client";

import { useState } from "react";

export function PdfRotateTool({ organizationId }: { organizationId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState("1-3");
  const [rotation, setRotation] = useState("90");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function rotate() {
    if (!file || !pages.trim() || busy) return;
    setBusy(true); setMessage(""); setError(false);
    try {
      const body = new FormData();
      body.append("file", file); body.append("pages", pages); body.append("rotation", rotation);
      const response = await fetch(`/api/organizations/${organizationId}/pdf/rotate`, { method: "POST", body });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === "string" ? payload.error : "La rotation a échoué.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = "pactora-pages-tournees.pdf";
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      setMessage("Rotation terminée. Le nouveau PDF a été téléchargé.");
    } catch (cause) {
      setError(true); setMessage(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally { setBusy(false); }
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Tourner les pages</h2></div></div>
      <p>Appliquez une rotation aux pages sélectionnées sans modifier les autres. Exemple : <strong>1-3,5,7</strong>.</p>
      <label className="field-label" htmlFor="pdf-rotate-file">Document PDF</label>
      <input id="pdf-rotate-file" type="file" accept="application/pdf,.pdf" className="form-input" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setMessage(""); }} />
      <label className="field-label" htmlFor="pdf-rotate-pages">Pages à tourner</label>
      <input id="pdf-rotate-pages" type="text" value={pages} onChange={(event) => setPages(event.target.value)} placeholder="Ex. : 1-3,5,7" className="form-input" />
      <label className="field-label" htmlFor="pdf-rotate-angle">Angle</label>
      <select id="pdf-rotate-angle" className="form-input" value={rotation} onChange={(event) => setRotation(event.target.value)}>
        <option value="90">90° à droite</option><option value="180">180°</option><option value="270">90° à gauche</option>
      </select>
      <p className="team-governance-note">PDF de 30 Mo maximum · 500 pages maximum · les pages non sélectionnées restent inchangées.</p>
      <div className="workspace-actions">
        <button type="button" className="primary-button" disabled={!file || !pages.trim() || busy} onClick={rotate}>{busy ? "Rotation en cours…" : "Tourner et télécharger"}</button>
        <button type="button" className="quiet-button" disabled={busy} onClick={() => { setFile(null); setPages("1-3"); setRotation("90"); setMessage(""); }}>Réinitialiser</button>
      </div>
      {message && <p role="status" aria-live="polite" className={error ? "auth-error" : "team-governance-note"}>{message}</p>}
    </section>
  );
}
