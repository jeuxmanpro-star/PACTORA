"use client";

import { useState } from "react";

export function PdfMergeTool({ organizationId }: { organizationId: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function merge() {
    if (files.length < 2 || busy) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const body = new FormData();
      files.forEach((file) => body.append("files", file));
      const response = await fetch(`/api/organizations/${organizationId}/pdf/merge`, { method: "POST", body });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === "string" ? payload.error : "La fusion a échoué.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "pactora-fusion.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("Fusion terminée. Votre PDF a été téléchargé.");
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Fusionner des PDF</h2></div></div>
      <p>Choisissez de 2 à 10 fichiers PDF. Les pages seront réunies dans l’ordre de sélection. Les fichiers sont traités pendant la requête et ne sont pas enregistrés dans votre bibliothèque.</p>
      <label className="field-label" htmlFor="pdf-merge-files">Fichiers PDF</label>
      <input id="pdf-merge-files" type="file" accept="application/pdf,.pdf" multiple
        onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setMessage(""); }}
        className="form-input" />
      <p className="team-governance-note">{files.length} fichier(s) sélectionné(s) · 30 Mo maximum au total · 500 pages maximum.</p>
      {files.length > 0 && <ol className="file-list">{files.map((file, index) => <li className="file-card" key={`${file.name}-${file.lastModified}-${index}`}><span className="file-icon">PDF</span><div><h3>{index + 1}. {file.name}</h3><p>{(file.size / 1024 / 1024).toFixed(2)} Mo</p></div></li>)}</ol>}
      <div className="workspace-actions">
        <button type="button" className="primary-button" disabled={files.length < 2 || busy} onClick={merge}>
          {busy ? "Fusion en cours…" : "Fusionner et télécharger"}
        </button>
        <button type="button" className="quiet-button" disabled={busy || files.length === 0} onClick={() => { setFiles([]); setMessage(""); }}>
          Réinitialiser
        </button>
      </div>
      {message && <p role="status" aria-live="polite" className={error ? "auth-error" : "team-governance-note"}>{message}</p>}
    </section>
  );
}
