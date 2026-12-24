"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist";
import { applyPdfMarkups, type PdfMarkup, type PdfMarkupKind } from "@/lib/pdf-annotations";
import styles from "./pdf-editor-tool.module.css";

const MAX_FILE_SIZE = 30 * 1024 * 1024;

export function PdfEditorTool() {
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewport, setViewport] = useState<PageViewport | null>(null);
  const [markups, setMarkups] = useState<PdfMarkup[]>([]);
  const [selectedText, setSelectedText] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Importez un PDF pour sélectionner et annoter son texte.");
  const [error, setError] = useState("");
  const documentRef = useRef<PDFDocumentProxy | null>(null);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const textLayerRef = useRef<{ cancel: () => void } | null>(null);
  const selectionRectsRef = useRef<Array<Omit<PdfMarkup, "kind" | "color">>>([]);

  useEffect(() => () => {
    renderTaskRef.current?.cancel();
    textLayerRef.current?.cancel();
    void documentRef.current?.destroy();
  }, []);

  useEffect(() => {
    if (!file || !documentRef.current) return;
    let active = true;
    renderTaskRef.current?.cancel();
    textLayerRef.current?.cancel();
    void renderPage().catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Impossible d’afficher cette page PDF.");
    });
    return () => {
      active = false;
      renderTaskRef.current?.cancel();
      textLayerRef.current?.cancel();
    };
  }, [file, currentPage]);

  useEffect(() => {
    const pageElement = pageRef.current;
    if (!pageElement || !viewport) return;
    let layer = pageElement.querySelector<HTMLDivElement>(".pactora-markup-layer");
    if (!layer) {
      layer = window.document.createElement("div");
      layer.className = `${styles.markupLayer} pactora-markup-layer`;
      pageElement.appendChild(layer);
    }
    layer.replaceChildren();
    for (const markup of markups.filter((item) => item.pageNumber === currentPage)) {
      const [left, top] = viewport.convertToViewportPoint(markup.x, markup.y + markup.height);
      const [right, bottom] = viewport.convertToViewportPoint(markup.x + markup.width, markup.y);
      const overlay = window.document.createElement("div");
      overlay.className = `${styles.markup} ${styles[markup.kind]}`;
      overlay.style.left = `${Math.min(left, right)}px`;
      overlay.style.top = `${Math.min(top, bottom)}px`;
      overlay.style.width = `${Math.abs(right - left)}px`;
      overlay.style.height = `${Math.abs(bottom - top)}px`;
      layer.appendChild(overlay);
    }
  }, [markups, currentPage, viewport]);

  async function loadFile(nextFile: File | null) {
    setError("");
    setMessage("");
    setFile(null);
    setViewport(null);
    setMarkups([]);
    setSelectedText("");
    selectionRectsRef.current = [];
    if (!nextFile) return;
    if (nextFile.type !== "application/pdf" || nextFile.size > MAX_FILE_SIZE) {
      setError("Choisissez un PDF de 30 Mo maximum.");
      return;
    }
    setLoading(true);
    try {
      await documentRef.current?.destroy();
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const document = await pdfjs.getDocument({ data: new Uint8Array(await nextFile.arrayBuffer()) }).promise;
      if (document.numPages < 1 || document.numPages > 500) {
        await document.destroy();
        throw new Error("Le document doit contenir entre 1 et 500 pages.");
      }
      documentRef.current = document;
      setFile(nextFile);
      setFileName(nextFile.name);
      setPageCount(document.numPages);
      setCurrentPage(1);
      setMessage("PDF chargé. Sélectionnez du texte dans la page, puis appliquez un surlignage ou un soulignement.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’ouvrir ce PDF.");
    } finally {
      setLoading(false);
    }
  }

  async function renderPage() {
    const document = documentRef.current;
    const host = pageContainerRef.current;
    if (!document || !host) return;
    const page = await document.getPage(currentPage);
    const baseViewport = page.getViewport({ scale: 1 });
    const availableWidth = Math.max(320, Math.min(host.clientWidth || 900, 1000));
    const scale = Math.min(1.55, availableWidth / baseViewport.width);
    const nextViewport = page.getViewport({ scale });
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const wrapper = window.document.createElement("div");
    wrapper.className = styles.page;
    wrapper.style.width = `${nextViewport.width}px`;
    wrapper.style.height = `${nextViewport.height}px`;
    wrapper.style.setProperty("--pdf-scale", String(scale));

    const canvas = window.document.createElement("canvas");
    canvas.width = Math.ceil(nextViewport.width * ratio);
    canvas.height = Math.ceil(nextViewport.height * ratio);
    canvas.style.width = `${nextViewport.width}px`;
    canvas.style.height = `${nextViewport.height}px`;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas indisponible.");
    const renderTask = page.render({
      canvasContext: context,
      viewport: nextViewport,
      transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
    });
    renderTaskRef.current = renderTask;
    await renderTask.promise;
    wrapper.appendChild(canvas);

    const textLayerDiv = window.document.createElement("div");
    textLayerDiv.className = "textLayer";
    textLayerDiv.style.width = `${nextViewport.width}px`;
    textLayerDiv.style.height = `${nextViewport.height}px`;
    textLayerDiv.style.setProperty("--scale-factor", String(scale));
    textLayerDiv.style.setProperty("--total-scale-factor", String(scale));
    wrapper.appendChild(textLayerDiv);

    const viewer = await import("pdfjs-dist/legacy/web/pdf_viewer.mjs");
    const textContent = await page.getTextContent();
    const textLayer = new viewer.TextLayer({
      container: textLayerDiv,
      textContentSource: textContent,
      viewport: nextViewport,
    });
    textLayerRef.current = textLayer;
    await textLayer.render();

    host.replaceChildren(wrapper);
    pageRef.current = wrapper;
    setViewport(nextViewport);
    selectionRectsRef.current = [];
    setSelectedText("");
    await page.cleanup();
  }

  function captureSelection() {
    const selection = window.getSelection();
    const selected = selection?.toString().trim() ?? "";
    const pageElement = pageRef.current;
    if (!selection || !selected || !pageElement || !viewport || selection.rangeCount === 0) {
      setSelectedText("");
      selectionRectsRef.current = [];
      return;
    }
    const range = selection.getRangeAt(0);
    if (!pageElement.contains(range.commonAncestorContainer)) return;
    const pageBounds = pageElement.getBoundingClientRect();
    const rectangles = Array.from(range.getClientRects()).filter((rect) => rect.width > 1 && rect.height > 1);
    const mapped = rectangles.map((rect) => {
      const [x1, y1] = viewport.convertToPdfPoint(rect.left - pageBounds.left, rect.top - pageBounds.top);
      const [x2, y2] = viewport.convertToPdfPoint(rect.right - pageBounds.left, rect.bottom - pageBounds.top);
      return {
        pageNumber: currentPage,
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.abs(x2 - x1),
        height: Math.abs(y2 - y1),
      };
    }).filter((rect) => rect.width > 0.2 && rect.height > 0.2);
    selectionRectsRef.current = mapped;
    setSelectedText(selected);
  }

  function addMarkup(kind: PdfMarkupKind) {
    const rectangles = selectionRectsRef.current;
    if (rectangles.length === 0) {
      setMessage("Sélectionnez d’abord une portion de texte dans la page.");
      return;
    }
    const color = kind === "highlight" ? "yellow" : undefined;
    const additions: PdfMarkup[] = rectangles.map((rect) => ({ ...rect, kind, ...(color ? { color } : {}) }));
    setMarkups((current) => [...current, ...additions]);
    setMessage(kind === "highlight" ? "Surlignage ajouté." : kind === "underline" ? "Soulignement ajouté." : "Texte barré.");
    window.getSelection()?.removeAllRanges();
    selectionRectsRef.current = [];
    setSelectedText("");
  }

  async function copySelection() {
    if (!selectedText) return;
    try {
      await navigator.clipboard.writeText(selectedText);
      setMessage("Texte copié.");
    } catch {
      setError("Le navigateur a refusé l’accès au presse-papiers. Utilisez Ctrl+C après avoir sélectionné le texte.");
    }
  }

  async function exportPdf() {
    if (!file || markups.length === 0 || busy) return;
    setBusy(true);
    setError("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const output = await applyPdfMarkups(bytes, markups);
      const blob = new Blob([output], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = `${file.name.replace(/\.pdf$/i, "")}-annote.pdf`;
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("PDF annoté téléchargé. Les marques sont intégrées au document exporté.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L’export du PDF a échoué.");
    } finally {
      setBusy(false);
    }
  }

  function removeLastMarkup() {
    setMarkups((current) => current.slice(0, -1));
    setMessage("Dernière annotation retirée.");
  }


  return (
    <section className="workspace-section space-y-4">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Éditeur PDF et annotations</h2></div>
      </div>
      <p>Sélectionnez directement le texte du PDF pour le copier, le surligner, le souligner ou le barrer. Les annotations sont intégrées dans un nouveau fichier PDF, sans envoyer le document au serveur.</p>
      <label className="field-label" htmlFor="pdf-editor-file">Document PDF</label>
      <input id="pdf-editor-file" type="file" accept="application/pdf,.pdf" className="form-input" disabled={loading || busy} onChange={(event) => { const next = event.target.files?.[0] ?? null; event.currentTarget.value = ""; void loadFile(next); }} />
      <p className="team-governance-note">Maximum 30 Mo et 500 pages. La sélection de texte nécessite un PDF contenant une couche texte ; les documents scannés doivent d’abord passer par l’OCR.</p>
      {file ? (
        <>
          <div className="file-card flex flex-wrap items-center justify-between gap-3 p-3">
            <span className="text-sm font-medium">{fileName} · {pageCount} page(s)</span>
            <div className="flex items-center gap-2">
              <button type="button" className="quiet-button" disabled={currentPage <= 1 || loading} onClick={() => setCurrentPage((value) => Math.max(1, value - 1))}>Précédente</button>
              <span className="text-sm tabular-nums">{currentPage} / {pageCount}</span>
              <button type="button" className="quiet-button" disabled={currentPage >= pageCount || loading} onClick={() => setCurrentPage((value) => Math.min(pageCount, value + 1))}>Suivante</button>
            </div>
          </div>
          <div className="file-card space-y-3 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="quiet-button" disabled={!selectedText} onClick={() => void copySelection()}>Copier le texte</button>
              <button type="button" className="quiet-button" disabled={!selectedText} onClick={() => addMarkup("highlight")}>Surligner</button>
              <button type="button" className="quiet-button" disabled={!selectedText} onClick={() => addMarkup("underline")}>Souligner</button>
              <button type="button" className="quiet-button" disabled={!selectedText} onClick={() => addMarkup("strikeout")}>Barrer</button>
              <button type="button" className="quiet-button" disabled={markups.length === 0 || busy} onClick={removeLastMarkup}>Annuler la dernière marque</button>
              <button type="button" className="primary-button" disabled={markups.length === 0 || busy} onClick={() => void exportPdf()}>{busy ? "Export…" : `Exporter le PDF (${markups.length})`}</button>
            </div>
            {selectedText ? <p className="text-xs text-[var(--muted)]">Sélection : {selectedText.slice(0, 240)}{selectedText.length > 240 ? "…" : ""}</p> : <p className="text-xs text-[var(--muted)]">Faites glisser la souris sur le texte de la page pour activer les outils.</p>}
          </div>
          <div className={styles.viewer} ref={pageContainerRef}>
            {loading ? <p>Chargement du PDF…</p> : null}
          </div>
          {viewport && pageRef.current ? (
            <div className="text-xs text-[var(--muted)]">{markups.filter((item) => item.pageNumber === currentPage).length} annotation(s) sur cette page · {markups.length} au total.</div>
          ) : null}
        </>
      ) : null}
      {loading ? <p role="status">Ouverture du document…</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      <p className="team-governance-note" role="status" aria-live="polite">{message}</p>
    </section>
  );
}
