"use client";

import { useRef, useState } from "react";
import { removeSignaturePaper } from "@/lib/signature-image";

type StudioStatus = "idle" | "ready" | "error";

/** Client-side cleanup: the source photo remains in the browser. */
export function SignatureImageStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<{ data: ImageData; width: number; height: number } | null>(null);
  const [status, setStatus] = useState<StudioStatus>("idle");
  const [message, setMessage] = useState("Importez une photo nette de votre signature.");
  const [inkColor, setInkColor] = useState("#181918");
  const [threshold, setThreshold] = useState(22);
  const [fileName, setFileName] = useState("signature-pactora.png");

  function applyCleanup(nextThreshold = threshold, nextColor = inkColor) {
    const source = sourceRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!source || !canvas || !context) return;
    const rgb = nextColor.match(/[a-f\d]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [24, 25, 24];
    const cleaned = removeSignaturePaper(source.data.data, source.width, source.height, {
      threshold: nextThreshold, inkColor: [rgb[0], rgb[1], rgb[2]],
    });
    const output = new ImageData(new Uint8ClampedArray(cleaned.pixels), source.width, source.height);
    context.putImageData(output, 0, 0);
    setStatus("ready");
    setMessage(cleaned.inkPixels ? "Fond supprimé. Vérifiez les traits sur plusieurs fonds avant l'export." : "Aucun trait détecté. Essayez une photo plus contrastée.");
  }

  async function processFile(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setStatus("error"); setMessage("Formats acceptés : PNG, JPG et WebP."); return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setStatus("error"); setMessage("La photo dépasse la limite de 12 Mio."); return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 6000 || bitmap.height > 6000 || bitmap.width * bitmap.height > 20_000_000) {
        bitmap.close(); throw new Error("Image trop grande. Limite : 20 mégapixels.");
      }
      const canvas = canvasRef.current;
      if (!canvas) { bitmap.close(); return; }
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) { bitmap.close(); throw new Error("Canvas non disponible dans ce navigateur."); }
      context.drawImage(bitmap, 0, 0); bitmap.close();
      sourceRef.current = { data: context.getImageData(0, 0, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
      setFileName((file.name.replace(/\.[^.]+$/, "") || "signature") + "-pactora.png");
      applyCleanup();
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Impossible de traiter cette image.");
    }
  }

  function download() {
    const canvas = canvasRef.current;
    if (!canvas || status !== "ready") return;
    const link = document.createElement("a");
    link.download = fileName;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return <section aria-labelledby="signature-studio-title" className="signature-studio">
    <div className="signature-studio-heading">
      <p className="eyebrow">ATELIER DE SIGNATURE</p>
      <h2 id="signature-studio-title">Convertir une photo en signature transparente</h2>
      <p>Le traitement est effectué dans votre navigateur : la photo originale n&apos;est pas téléversée.</p>
    </div>
    <label className="signature-upload">
      <span>Choisir une photo (PNG, JPG, WebP · 12 Mio max.)</span>
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void processFile(event.target.files?.[0])}/>
    </label>
    <div className="signature-studio-controls">
      <label>Couleur de l&apos;encre <input aria-label="Couleur de l'encre" type="color" value={inkColor} onChange={(event) => { setInkColor(event.target.value); applyCleanup(threshold, event.target.value); }}/></label>
      <label>Seuil de nettoyage <input aria-label="Seuil de nettoyage" type="range" min="5" max="70" value={threshold} onChange={(event) => { const value = Number(event.target.value); setThreshold(value); applyCleanup(value); }}/><output>{threshold}</output></label>
      <button type="button" className="quiet-button" onClick={() => { setThreshold(22); setInkColor("#181918"); applyCleanup(22, "#181918"); }}>Réinitialiser</button>
    </div>
    <div className="signature-preview" aria-label="Aperçu sur fond quadrillé">
      <canvas ref={canvasRef} aria-label="Signature détourée" />
      {status === "idle" && <span>Aperçu de la signature</span>}
    </div>
    <p role="status" aria-live="polite" className={status === "error" ? "signature-error" : "signature-status"}>{message}</p>
    <button type="button" className="primary-button" onClick={download} disabled={status !== "ready"}>Télécharger la signature PNG</button>
    <p className="signature-studio-note">Cette exportation produit une image réutilisable, pas une preuve d&apos;identité ni une signature électronique qualifiée. Vérifiez le rendu et conservez l&apos;original.</p>
  </section>;
}
