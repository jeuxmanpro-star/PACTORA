"use client";

import { useEffect, useRef, useState } from "react";

type PdfPage = { pageNumber: number; preview: string };

export function PdfOrganizeTool({ organizationId }: { organizationId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PdfPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => () => { for (const url of urls.current) URL.revokeObjectURL(url); }, []);

  async function loadFile(nextFile: File | null) {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
    setFile(nextFile); setPages([]); setMessage(""); setError(false);
    if (!nextFile) return;
    if (nextFile.size > 30 * 1024 * 1024) { setError(true); setMessage("Le PDF dépasse la limite de 30 Mo."); setFile(null); return; }
    setLoading(true);
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const bytes = await nextFile.arrayBuffer();
      const document = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
      const rendered: PdfPage[] = [];
      try {
      if (document.numPages > 500) throw new Error("Le document dépasse la limite de 500 pages.");
      for (let number = 1; number <= document.numPages; number++) {
        const page = await document.getPage(number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(0.42, 150 / Math.max(base.width, base.height)) });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Aperçu PDF indisponible.");
        await page.render({ canvasContext: context, viewport, canvas }).promise;
        rendered.push({ pageNumber: number, preview: canvas.toDataURL("image/jpeg", 0.72) });
        canvas.width = 0; canvas.height = 0;
        page.cleanup();
      }
      } finally {
        await document.destroy();
      }
      setPages(rendered);
    } catch (cause) {
      setFile(null); setPages([]); setError(true);
      setMessage(cause instanceof Error ? cause.message : "Impossible de lire ce PDF.");
    } finally { setLoading(false); }
  }

  function movePage(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || to >= pages.length) return;
    setPages((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  }

  function removePage(index: number) {
    setPages((current) => current.filter((_, position) => position !== index));
    setMessage("Page retirée de la sélection. Elle sera supprimée du PDF exporté.");
  }

  async function exportPdf() {
    if (!file || pages.length === 0 || busy) return;
    setBusy(true); setMessage(""); setError(false);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("order", JSON.stringify(pages.map((page) => page.pageNumber)));
      const response = await fetch(`/api/organizations/${organizationId}/pdf/organize`, { method: "POST", body });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === "string" ? payload.error : "L’export a échoué.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = window.document.createElement("a");
      link.href = url; link.download = "pactora-pages-organisees.pdf";
      window.document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("PDF organisé téléchargé. Le texte et les éléments vectoriels sont conservés.");
    } catch (cause) {
      setError(true); setMessage(cause instanceof Error ? cause.message : "Une erreur est survenue.");
    } finally { setBusy(false); }
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Organiser les pages</h2></div></div>
      <p>Déplacez les miniatures pour changer l’ordre. Retirez les pages inutiles, puis exportez un nouveau PDF sans rasteriser le contenu.</p>
      <label className="field-label" htmlFor="pdf-organize-file">Document PDF</label>
      <input id="pdf-organize-file" type="file" accept="application/pdf,.pdf" className="form-input" disabled={loading || busy} onChange={(event) => void loadFile(event.target.files?.[0] ?? null)} />
      <p className="team-governance-note">Fichier de 30 Mo maximum · 500 pages maximum · aperçu local dans le navigateur.</p>
      {loading && <p role="status">Chargement des miniatures PDF…</p>}
      {pages.length > 0 && <>
        <div className="workspace-actions">
          <strong>{pages.length} page(s) conservée(s)</strong>
          <button type="button" className="quiet-button" disabled={busy || pages.length === 0} onClick={() => setPages((current) => [...current].sort((a, b) => a.pageNumber - b.pageNumber))}>Rétablir l’ordre initial</button>
        </div>
        <ol aria-label="Pages du PDF, déplaçables" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {pages.map((page, index) => (
            <li key={page.pageNumber}
              draggable={!busy}
              onDragStart={() => setDragged(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); if (dragged !== null) movePage(dragged, index); setDragged(null); }}
              onDragEnd={() => setDragged(null)}
              className={`rounded-xl border p-2 ${dragged === index ? "opacity-50" : ""}`}>
              <div className="mb-2 flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold">Position {index + 1}</span>
                <span className="text-slate-500">Page {page.pageNumber}</span>
              </div>
              <img src={page.preview} alt={`Aperçu de la page ${page.pageNumber}`} className="mx-auto aspect-[3/4] w-full bg-slate-50 object-contain" draggable={false} />
              <div className="mt-2 flex justify-between gap-2">
                <button type="button" className="quiet-button" disabled={index === 0 || busy} onClick={() => movePage(index, index - 1)} aria-label={`Déplacer la page ${page.pageNumber} vers le haut`}>↑</button>
                <button type="button" className="quiet-button" disabled={index === pages.length - 1 || busy} onClick={() => movePage(index, index + 1)} aria-label={`Déplacer la page ${page.pageNumber} vers le bas`}>↓</button>
                <button type="button" className="quiet-button" disabled={pages.length <= 1 || busy} onClick={() => removePage(index)}>Retirer</button>
              </div>
            </li>
          ))}
        </ol>
        <div className="workspace-actions">
          <button type="button" className="primary-button" disabled={busy || pages.length === 0} onClick={exportPdf}>{busy ? "Création du PDF…" : "Exporter le PDF organisé"}</button>
        </div>
      </>}
      {message && <p role="status" aria-live="polite" className={error ? "auth-error" : "team-governance-note"}>{message}</p>}
    </section>
  );
}
