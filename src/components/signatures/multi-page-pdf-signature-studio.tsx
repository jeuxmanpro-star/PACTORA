"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { degrees, PDFDocument } from "pdf-lib";
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { toPdfImagePlacement } from "@/lib/signature-pdf-placement";

GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";

type Placement = { pageNumber: number; x: number; y: number; width: number; rotation: number };
const PDF_SCALE = 1.35;

export function MultiPagePdfSignatureStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfJsRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderSequenceRef = useRef(0);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const signatureBytesRef = useRef<Uint8Array | null>(null);
  const signatureBitmapRef = useRef<ImageBitmap | null>(null);
  const importSignatureRef = useRef<(file?: File) => Promise<void>>(async () => undefined);
  const basePixelsRef = useRef<ImageData | null>(null);
  const placementsRef = useRef<Placement[]>([]);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [signatureReady, setSignatureReady] = useState(false);
  const [signatureType, setSignatureType] = useState<"png" | "jpg">("png");
  const [message, setMessage] = useState("Importez un PDF et une signature PNG transparente.");
  const [busy, setBusy] = useState(false);

  function currentPlacement() { return placementsRef.current.find((item) => item.pageNumber === pageNumber); }

  function drawOverlay(placement = currentPlacement()) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const bitmap = signatureBitmapRef.current;
    const base = basePixelsRef.current;
    if (!canvas || !context || !base) return;
    context.putImageData(base, 0, 0);
    if (!placement || !bitmap) return;
    const width = placement.width * canvas.width;
    const height = width * bitmap.height / bitmap.width;
    context.save();
    context.translate(placement.x * canvas.width, placement.y * canvas.height);
    context.rotate(placement.rotation * Math.PI / 180);
    context.drawImage(bitmap, -width / 2, -height / 2, width, height);
    context.restore();
  }

  async function renderPage(nextPage: number) {
    const pdf = pdfJsRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas) return;
    const sequence = ++renderSequenceRef.current;
    renderTaskRef.current?.cancel();
    const page = await pdf.getPage(nextPage);
    if (sequence !== renderSequenceRef.current) return;
    const viewport = page.getViewport({ scale: PDF_SCALE, rotation: 0 });
    if (viewport.width * viewport.height > 18_000_000) throw new Error("Cette page PDF dépasse la limite de prévisualisation de 18 mégapixels.");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas indisponible dans ce navigateur.");
    const task = page.render({ canvasContext: context, viewport });
    renderTaskRef.current = task;
    try { await task.promise; } catch (error) { if (sequence !== renderSequenceRef.current) return; throw error; }
    if (sequence !== renderSequenceRef.current) return;
    renderTaskRef.current = null;
    basePixelsRef.current = context.getImageData(0, 0, canvas.width, canvas.height);
    drawOverlay(placementsRef.current.find((item) => item.pageNumber === nextPage));
  }

  async function importPdf(file?: File) {
    if (!file) return;
    if (file.type !== "application/pdf" || file.size > 35 * 1024 * 1024) {
      setMessage("Choisissez un PDF de 35 Mio maximum."); return;
    }
    try {
      const previousPdf = pdfJsRef.current;
      if (previousPdf) await previousPdf.destroy();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const task = getDocument({ data: bytes.slice(), isEvalSupported: false });
      const pdf = await task.promise;
      if (pdf.numPages > 100) { await pdf.destroy(); throw new Error("Limite de 100 pages par document."); }
      pdfJsRef.current = pdf;
      pdfBytesRef.current = bytes;
      const initialPlacements = signatureReady ? [{ pageNumber: 1, x: 0.72, y: 0.82, width: 0.24, rotation: 0 }] : [];
      placementsRef.current = initialPlacements;
      setPlacements(initialPlacements); setPageCount(pdf.numPages); setPageNumber(1);
      await renderPage(1);
      setMessage(`PDF chargé : ${pdf.numPages} page(s). Importez une signature PNG pour commencer.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossible d'ouvrir ce PDF.");
    }
  }

  async function importSignature(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setMessage("La signature doit être un PNG ou JPG de 8 Mio maximum."); return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 12_000_000) { bitmap.close(); throw new Error("Signature trop grande : maximum 12 mégapixels."); }
      signatureBitmapRef.current?.close();
      signatureBitmapRef.current = bitmap;
      signatureBytesRef.current = new Uint8Array(await file.arrayBuffer());
      setSignatureType(file.type === "image/jpeg" ? "jpg" : "png");
      setSignatureReady(true);
      const existing = currentPlacement();
      if (!existing) {
        const next = [...placementsRef.current, { pageNumber, x: 0.72, y: 0.82, width: 0.24, rotation: 0 }];
        placementsRef.current = next; setPlacements(next);
      }
      drawOverlay();
      setMessage("Signature chargée. Déplacez-la sur la page et réglez sa taille ou son angle.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossible de lire la signature.");
    }
  }

  importSignatureRef.current = importSignature;

  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ url: string; mimeType: string; displayName: string }>).detail;
      if (!detail?.url || !["image/png", "image/jpeg", "image/webp"].includes(detail.mimeType)) return;
      void (async () => {
        try {
          const response = await fetch(detail.url);
          if (!response.ok) throw new Error("La signature privée n’a pas pu être téléchargée.");
          const blob = await response.blob();
          if (detail.mimeType === "image/webp") {
            const bitmap = await createImageBitmap(blob);
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            const context = canvas.getContext("2d");
            if (!context) { bitmap.close(); throw new Error("Conversion WebP indisponible."); }
            context.drawImage(bitmap, 0, 0); bitmap.close();
            const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Conversion WebP impossible.")), "image/png"));
            await importSignatureRef.current(new File([png], `${detail.displayName}.png`, { type: "image/png" }));
          } else {
            await importSignatureRef.current(new File([blob], detail.displayName, { type: detail.mimeType }));
          }
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Impossible de charger cette signature.");
        }
      })();
    };
    window.addEventListener("pactora:signature-asset-selected", listener);
    return () => window.removeEventListener("pactora:signature-asset-selected", listener);
  }, []);

  function changePage(value: number) {
    const next = Math.max(1, Math.min(pageCount, value));
    setPageNumber(next);
    if (signatureReady && !placementsRef.current.some((item) => item.pageNumber === next)) {
      const nextPlacements = [...placementsRef.current, { pageNumber: next, x: 0.72, y: 0.82, width: 0.24, rotation: 0 }];
      placementsRef.current = nextPlacements; setPlacements(nextPlacements);
    }
    void renderPage(next).catch((error) => setMessage(error instanceof Error ? error.message : "Impossible d'afficher cette page."));
  }

  function updatePlacement(patch: Partial<Placement>) {
    const existing = currentPlacement();
    if (!existing) return;
    const next = placementsRef.current.map((item) => item.pageNumber === pageNumber ? { ...item, ...patch } : item);
    placementsRef.current = next; setPlacements(next);
    drawOverlay(next.find((item) => item.pageNumber === pageNumber));
  }

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const placement = currentPlacement();
    if (!placement || !signatureReady) return;
    dragRef.current = { startX: event.clientX, startY: event.clientY, originX: placement.x, originY: placement.y };
    event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
  }
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    updatePlacement({
      x: Math.max(0, Math.min(1, dragRef.current.originX + (event.clientX - dragRef.current.startX) / rect.width)),
      y: Math.max(0, Math.min(1, dragRef.current.originY + (event.clientY - dragRef.current.startY) / rect.height)),
    });
  }
  function pointerUp() { dragRef.current = null; }

  async function exportPdf() {
    const source = pdfBytesRef.current;
    const signature = signatureBytesRef.current;
    const bitmap = signatureBitmapRef.current;
    if (!source || !signature || !bitmap || !placementsRef.current.length) return;
    setBusy(true);
    try {
      const pdfDocument = await PDFDocument.load(source);
      const embedded = signatureType === "jpg" ? await pdfDocument.embedJpg(signature) : await pdfDocument.embedPng(signature);
      for (const placement of placementsRef.current) {
        const page = pdfDocument.getPage(placement.pageNumber - 1);
        const size = page.getSize();
        const mapped = toPdfImagePlacement({
          centerX: placement.x, centerY: placement.y, widthRatio: placement.width,
          imageWidth: bitmap.width, imageHeight: bitmap.height,
          pageWidth: size.width, pageHeight: size.height,
        });
        page.drawImage(embedded, { ...mapped, rotate: degrees(placement.rotation) });
      }
      const output = await pdfDocument.save({ useObjectStreams: false });
      const buffer = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength) as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([buffer], { type: "application/pdf" }));
      const link = document.createElement("a"); link.href = url; link.download = "pactora-document-signe.pdf"; link.click();
      URL.revokeObjectURL(url);
      setMessage(`PDF exporté avec ${placementsRef.current.length} emplacement(s) de signature. Toutes les pages non modifiées sont conservées.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossible de créer le PDF signé.");
    } finally { setBusy(false); }
  }

  const active = placements.find((item) => item.pageNumber === pageNumber);
  return <section className="signature-placement">
    <div className="signature-placement-heading">
      <p className="eyebrow">ÉDITEUR PDF MULTIPAGE</p>
      <h2>Signer un PDF existant</h2>
      <p>Le PDF original est conservé page par page. Ajoutez une signature PNG/JPG, positionnez-la sur les pages voulues, puis exportez une nouvelle copie.</p>
    </div>
    <div className="signature-placement-imports">
      <label>1. Document PDF <input type="file" accept="application/pdf,.pdf" onChange={(e) => void importPdf(e.target.files?.[0])}/></label>
      <label>2. Signature <input type="file" accept="image/png,image/jpeg" onChange={(e) => void importSignature(e.target.files?.[0])}/></label>
    </div>
    {pageCount > 0 && <div className="signature-placement-controls">
      <label>Page <input type="number" min="1" max={pageCount} value={pageNumber} onChange={(e) => changePage(Number(e.target.value) || 1)}/><output>/ {pageCount}</output></label>
      <button type="button" className="quiet-button" disabled={pageNumber <= 1} onClick={() => changePage(pageNumber - 1)}>Page précédente</button>
      <button type="button" className="quiet-button" disabled={pageNumber >= pageCount} onClick={() => changePage(pageNumber + 1)}>Page suivante</button>
      <label>Taille <input type="range" min="5" max="55" value={Math.round((active?.width ?? .24) * 100)} onChange={(e) => updatePlacement({ width: Number(e.target.value) / 100 })}/><output>{Math.round((active?.width ?? .24) * 100)}%</output></label>
      <label>Rotation <input type="range" min="-45" max="45" value={active?.rotation ?? 0} onChange={(e) => updatePlacement({ rotation: Number(e.target.value) })}/><output>{active?.rotation ?? 0}°</output></label>
    </div>}
    <div className="signature-placement-preview">
      <canvas ref={canvasRef} aria-label="Aperçu du PDF avec signature" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}/>
      {!pageCount && <span>L&apos;aperçu du PDF apparaîtra ici</span>}
    </div>
    <p className="signature-status" role="status" aria-live="polite">{message}</p>
    <div className="signature-placement-actions">
      <button type="button" className="primary-button" disabled={!pageCount || !signatureReady || !placements.length || busy} onClick={() => void exportPdf()}>{busy ? "Création du PDF…" : "Exporter le PDF signé"}</button>
    </div>
    <p className="signature-studio-note">L&apos;export préserve les pages, textes et éléments PDF existants, puis ajoute les images de signature aux pages sélectionnées. Une image de signature reste une signature graphique : le circuit de consentement et le dossier de preuve électronique sont distincts.</p>
  </section>;
}
