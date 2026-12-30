"use client";

import { useState } from "react";

type Operation = "watermark" | "page-numbers";

export function PdfDecorationTool({ organizationId }: { organizationId: string }) {
  const [operation, setOperation] = useState<Operation>("watermark");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("CONFIDENTIEL");
  const [opacity, setOpacity] = useState("0.22");
  const [rotation, setRotation] = useState("45");
  const [fontSize, setFontSize] = useState("48");
  const [position, setPosition] = useState("bottom-center");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  async function processPdf() {
    if (!file || busy) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("operation", operation);
      if (operation === "watermark") {
        body.append("text", text);
        body.append("opacity", opacity);
        body.append("rotation", rotation);
        body.append("fontSize", fontSize);
      } else {
        body.append("position", position);
        body.append("fontSize", fontSize);
        body.append("format", "fraction");
      }
      const response = await fetch(`/api/organizations/${organizationId}/pdf/decorate`, { method: "POST", body });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === "string" ? payload.error : "Le traitement a échoué.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = operation === "watermark" ? "pactora-filigrane.pdf" : "pactora-numerotation.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("Traitement terminé. Votre PDF a été téléchargé.");
    } catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Personnaliser un PDF</h2></div></div>
      <div className="workspace-actions">
        <button type="button" className={operation === "watermark" ? "primary-button" : "quiet-button"} onClick={() => { setOperation("watermark"); setMessage(""); }}>Filigrane</button>
        <button type="button" className={operation === "page-numbers" ? "primary-button" : "quiet-button"} onClick={() => { setOperation("page-numbers"); setMessage(""); }}>Numéros de page</button>
      </div>
      <label className="field-label" htmlFor="pdf-decoration-file">Document PDF</label>
      <input id="pdf-decoration-file" type="file" accept="application/pdf,.pdf" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setMessage(""); }} className="form-input" />
      {operation === "watermark" ? <>
        <label className="field-label" htmlFor="pdf-watermark-text">Texte du filigrane</label>
        <input id="pdf-watermark-text" value={text} onChange={(event) => setText(event.target.value)} maxLength={160} className="form-input" />
        <label className="field-label" htmlFor="pdf-watermark-opacity">Opacité (0,05 à 0,8)</label>
        <input id="pdf-watermark-opacity" type="number" min="0.05" max="0.8" step="0.05" value={opacity} onChange={(event) => setOpacity(event.target.value)} className="form-input" />
        <label className="field-label" htmlFor="pdf-watermark-rotation">Rotation (-90° à 90°)</label>
        <input id="pdf-watermark-rotation" type="number" min="-90" max="90" value={rotation} onChange={(event) => setRotation(event.target.value)} className="form-input" />
        <label className="field-label" htmlFor="pdf-decoration-size">Taille du texte</label>
        <input id="pdf-decoration-size" type="number" min="8" max="120" value={fontSize} onChange={(event) => setFontSize(event.target.value)} className="form-input" />
      </> : <>
        <label className="field-label" htmlFor="pdf-page-number-position">Position des numéros</label>
        <select id="pdf-page-number-position" value={position} onChange={(event) => setPosition(event.target.value)} className="form-input">
          <option value="bottom-center">Bas, centré</option><option value="bottom-left">Bas, gauche</option><option value="bottom-right">Bas, droite</option>
          <option value="top-center">Haut, centré</option><option value="top-left">Haut, gauche</option><option value="top-right">Haut, droite</option>
        </select>
        <label className="field-label" htmlFor="pdf-decoration-size">Taille des numéros</label>
        <input id="pdf-decoration-size" type="number" min="6" max="36" value={fontSize} onChange={(event) => setFontSize(event.target.value)} className="form-input" />
      </>}
      <p className="team-governance-note">PDF de 30 Mo maximum · 500 pages maximum. Le document est traité dans l’espace sécurisé de votre organisation.</p>
      <button type="button" className="primary-button" disabled={!file || busy || (operation === "watermark" && !text.trim())} onClick={processPdf}>
        {busy ? "Traitement en cours…" : "Appliquer et télécharger"}
      </button>
      {message && <p role="status" aria-live="polite" className={error ? "auth-error" : "team-governance-note"}>{message}</p>}
    </section>
  );
}
