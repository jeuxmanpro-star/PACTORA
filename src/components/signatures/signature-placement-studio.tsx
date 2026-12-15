"use client";

import { useRef, useState, type PointerEvent } from "react";
import { buildSinglePagePdf } from "@/lib/raster-page-pdf";

const MAX_SIDE = 1800;

export function SignaturePlacementStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const documentRef = useRef<HTMLImageElement | null>(null);
  const signatureRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [documentReady, setDocumentReady] = useState(false);
  const [signatureReady, setSignatureReady] = useState(false);
  const [left, setLeft] = useState(0.58);
  const [top, setTop] = useState(0.76);
  const [scale, setScale] = useState(0.22);
  const [rotation, setRotation] = useState(0);
  const [opacity, setOpacity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Importez une page de document et une signature PNG.");

  function redraw(nextLeft = left, nextTop = top, nextScale = scale, nextRotation = rotation, nextOpacity = opacity) {
    const canvas = canvasRef.current;
    const doc = documentRef.current;
    const signature = signatureRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !doc || !signature) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(doc, 0, 0, canvas.width, canvas.height);
    const signatureWidth = canvas.width * nextScale;
    const signatureHeight = signatureWidth * signature.naturalHeight / signature.naturalWidth;
    context.save();
    context.globalAlpha = nextOpacity;
    context.translate(nextLeft * canvas.width, nextTop * canvas.height);
    context.rotate(nextRotation * Math.PI / 180);
    context.drawImage(signature, -signatureWidth / 2, -signatureHeight / 2, signatureWidth, signatureHeight);
    context.restore();
  }

  function loadImage(file: File, kind: "document" | "signature") {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 16 * 1024 * 1024) {
      setMessage("Importez une image PNG, JPG ou WebP de 16 Mio maximum."); return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (image.width * image.height > 24_000_000) { URL.revokeObjectURL(url); setMessage("Image trop grande : maximum 24 mégapixels."); return; }
      if (kind === "document") {
        const ratio = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        documentRef.current = image; setDocumentReady(true);
      } else {
        signatureRef.current = image; setSignatureReady(true);
      }
      redraw(); setMessage(kind === "document" ? "Page chargée. Importez la signature à positionner." : "Signature chargée. Faites-la glisser sur le document.");
    };
    image.onerror = () => { URL.revokeObjectURL(url); setMessage("Impossible de lire cette image."); };
    image.src = url;
  }

  function pointerDown(event: PointerEvent<HTMLCanvasElement>) {
    if (!signatureReady) return;
    dragRef.current = { x: event.clientX, y: event.clientY, left, top };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function pointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current || !canvasRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const nextLeft = Math.max(0, Math.min(1, dragRef.current.left + (event.clientX - dragRef.current.x) / rect.width));
    const nextTop = Math.max(0, Math.min(1, dragRef.current.top + (event.clientY - dragRef.current.y) / rect.height));
    setLeft(nextLeft); setTop(nextTop); redraw(nextLeft, nextTop);
  }
  function pointerUp() { dragRef.current = null; redraw(); }

  async function exportPdf() {
    const canvas = canvasRef.current;
    if (!canvas || !documentReady || !signatureReady) return;
    setBusy(true);
    try {
      redraw();
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Échec de création de l'image PDF.")), "image/jpeg", 0.94));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const pdf = buildSinglePagePdf(bytes, canvas.width, canvas.height);
      const pdfBuffer = pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
      const url = URL.createObjectURL(new Blob([pdfBuffer], { type: "application/pdf" }));
      const link = document.createElement("a"); link.href = url; link.download = "document-signe-pactora.pdf"; link.click();
      URL.revokeObjectURL(url);
      setMessage("PDF créé. Le document et la signature sont aplatis sur une page.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossible de générer le PDF.");
    } finally { setBusy(false); }
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas || !documentReady || !signatureReady) return;
    redraw();
    const link = document.createElement("a"); link.download = "document-signe-pactora.png";
    link.href = canvas.toDataURL("image/png"); link.click();
  }

  return <section className="signature-placement">
    <div className="signature-placement-heading">
      <p className="eyebrow">COMPOSITION DOCUMENTAIRE</p>
      <h2>Placer une signature sur une page</h2>
      <p>Importez une image de page (photo ou scan) et une signature transparente. Déplacez-la directement sur le document, puis exportez une page PDF.</p>
    </div>
    <div className="signature-placement-imports">
      <label>1. Page du document <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) loadImage(file, "document"); }}/></label>
      <label>2. Signature PNG <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) loadImage(file, "signature"); }}/></label>
    </div>
    <div className="signature-placement-controls">
      <label>Taille <input type="range" min="6" max="55" value={Math.round(scale * 100)} onChange={(e) => { const value = Number(e.target.value) / 100; setScale(value); redraw(left, top, value); }}/><output>{Math.round(scale * 100)}%</output></label>
      <label>Rotation <input type="range" min="-45" max="45" value={rotation} onChange={(e) => { const value = Number(e.target.value); setRotation(value); redraw(left, top, scale, value); }}/><output>{rotation}°</output></label>
      <label>Opacité <input type="range" min="20" max="100" value={Math.round(opacity * 100)} onChange={(e) => { const value = Number(e.target.value) / 100; setOpacity(value); redraw(left, top, scale, rotation, value); }}/><output>{Math.round(opacity * 100)}%</output></label>
      <button type="button" className="quiet-button" onClick={() => { setLeft(.58); setTop(.76); setScale(.22); setRotation(0); setOpacity(1); redraw(.58, .76, .22, 0, 1); }}>Réinitialiser la position</button>
    </div>
    <div className="signature-placement-preview">
      <canvas ref={canvasRef} aria-label="Aperçu de la page avec signature" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}/>
      {!documentReady && <span>L&apos;aperçu du document apparaîtra ici</span>}
    </div>
    <p className="signature-status" role="status" aria-live="polite">{message}</p>
    <div className="signature-placement-actions">
      <button type="button" className="primary-button" disabled={!documentReady || !signatureReady || busy} onClick={() => void exportPdf()}>{busy ? "Création du PDF…" : "Télécharger le PDF"}</button>
      <button type="button" className="quiet-button" disabled={!documentReady || !signatureReady} onClick={exportPng}>Exporter aussi en PNG</button>
    </div>
    <p className="signature-studio-note">Cette première composition prend en charge une page image (photo ou scan), pas encore les PDF multipages importés. Le résultat est aplati : il ne constitue pas une signature cryptographique ni une preuve d&apos;identité.</p>
  </section>;
}
