"use client";

import { useRef, useState } from "react";
import { removeSignaturePaper } from "@/lib/signature-image";

type StudioStatus = "idle" | "ready" | "error";
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];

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

    const rgb = nextColor.match(/[a-f\d]{2}/gi)?.map((part) => Number.parseInt(part, 16)) ?? [24, 25, 24];
    const cleaned = removeSignaturePaper(source.data.data, source.width, source.height, {
      threshold: nextThreshold,
      inkColor: [rgb[0], rgb[1], rgb[2]],
    });
    const output = context.createImageData(source.width, source.height);
    output.data.set(cleaned.pixels);
    context.putImageData(output, 0, 0);
    setStatus("ready");
    setMessage(cleaned.inkPixels
      ? "Fond retiré. Contrôlez le rendu avant de télécharger."
      : "Aucun trait détecté. Essayez une photo plus contrastée.");
  }

  async function processFile(file?: File) {
    if (!file) return;
    sourceRef.current = null;
    setStatus("idle");
    setMessage("Analyse de l’image en cours…");

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setStatus("error");
      setMessage("Format refusé. Utilisez un fichier PNG, JPG ou WebP.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setStatus("error");
      setMessage("Fichier trop volumineux. La limite est de 12 Mio.");
      return;
    }

    let bitmap: ImageBitmap | null = null;
    try {
      if (typeof createImageBitmap !== "function") throw new Error("L’import d’image n’est pas pris en charge par ce navigateur.");
      bitmap = await createImageBitmap(file);
      if (bitmap.width < 2 || bitmap.height < 2 || bitmap.width > 6000 || bitmap.height > 6000 || bitmap.width * bitmap.height > MAX_PIXELS) {
        throw new Error("Dimensions refusées. Maximum : 6 000 × 6 000 pixels et 20 mégapixels.");
      }

      const canvas = canvasRef.current;
      if (!canvas) throw new Error("Zone d’aperçu indisponible.");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Canvas non disponible dans ce navigateur.");

      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0);
      sourceRef.current = {
        data: context.getImageData(0, 0, canvas.width, canvas.height),
        width: canvas.width,
        height: canvas.height,
      };
      setFileName(`${file.name.replace(/\.[^.]+$/, "") || "signature"}-pactora.png`);
      applyCleanup();
    } catch (error) {
      sourceRef.current = null;
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Impossible de traiter cette image.");
    } finally {
      bitmap?.close();
    }
  }

  function download() {
    const canvas = canvasRef.current;
    if (!canvas || status !== "ready") return;
    canvas.toBlob((blob) => {
      if (!blob) {
        setStatus("error");
        setMessage("Impossible de générer le PNG. Réessayez avec une image plus petite.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <section aria-labelledby="signature-image-studio-title" className="signature-studio">
      <div className="signature-studio-heading">
        <p className="eyebrow">IMPORT ET NETTOYAGE</p>
        <h2 id="signature-image-studio-title">Transformer une photo en signature PNG</h2>
        <p>Le traitement se déroule dans votre navigateur. La photo originale n’est pas téléversée.</p>
      </div>
      <label className="signature-upload">
        <span>Choisir une image (PNG, JPG ou WebP · 12 Mio maximum)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void processFile(event.target.files?.[0])} />
      </label>
      <div className="signature-studio-controls">
        <label>Couleur de l’encre <input aria-label="Couleur de l’encre" type="color" value={inkColor} onChange={(event) => { setInkColor(event.target.value); applyCleanup(threshold, event.target.value); }} /></label>
        <label>Seuil <input aria-label="Seuil de suppression du fond" type="range" min="5" max="70" value={threshold} onChange={(event) => { const value = Number(event.target.value); setThreshold(value); applyCleanup(value); }} /><output>{threshold}</output></label>
        <button type="button" className="quiet-button" onClick={() => { setThreshold(22); setInkColor("#181918"); applyCleanup(22, "#181918"); }}>Réinitialiser</button>
      </div>
      <div className="signature-preview" aria-label="Aperçu de la signature sur fond quadrillé">
        <canvas ref={canvasRef} aria-label="Aperçu de la signature détourée" />
        {status === "idle" && <span>Aperçu de la signature</span>}
      </div>
      <p role="status" aria-live="polite" className={status === "error" ? "signature-error" : "signature-status"}>{message}</p>
      <button type="button" className="primary-button" onClick={download} disabled={status !== "ready"}>Télécharger le PNG transparent</button>
      <p className="signature-studio-note">Cette image est un actif graphique réutilisable. Elle ne prouve pas l’identité du signataire et ne constitue pas, à elle seule, une signature électronique qualifiée.</p>
    </section>
  );
}
