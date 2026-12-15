"use client";

import { useRef, useState } from "react";
import { removeSignaturePaper } from "@/lib/signature-image";

type StudioStatus = "idle" | "ready" | "error";

/** Client-side cleanup: neither the source photo nor the result is uploaded. */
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
      threshold: nextThreshold,
      inkColor: [rgb[0] ?? 24, rgb[1] ?? 25, rgb[2] ?? 24],
    });
    context.putImageData(new ImageData(new Uint8ClampedArray(cleaned.pixels), source.width, source.height), 0, 0);
    setStatus("ready");
    setMessage(cleaned.inkPixels
      ? "Fond supprimé. Vérifiez les traits sur plusieurs fonds avant l’export."
      : "Aucun trait détecté. Essayez une photo plus contrastée.");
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
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) { bitmap.close(); throw new Error("Canvas non disponible dans ce navigateur."); }
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      sourceRef.current = {
        data: context.getImageData(0, 0, canvas.width, canvas.height),
        width: canvas.width,
        height: canvas.height,
      };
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
    canvas.toBlob((blob) => {
      if (!blob) { setStatus("error"); setMessage("Le navigateur n’a pas pu créer le PNG."); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = fileName;
      link.href = url;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <section aria-labelledby="signature-image-studio-title" className="signature-image-studio">
      <div className="signature-studio-heading">
        <p className="eyebrow">IMPORT ET NETTOYAGE</p>
        <h2 id="signature-image-studio-title">Transformer une photo en signature transparente</h2>
        <p>Le traitement se fait dans votre navigateur. La photo originale n’est pas téléversée ni conservée par Pactora.</p>
      </div>
      <label className="signature-image-upload">
        <span>Importer une image (PNG, JPG ou WebP · 12 Mio maximum)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void processFile(event.target.files?.[0])} />
      </label>
      <div className="signature-studio-controls">
        <label>Couleur de l’encre
          <input aria-label="Couleur de l’encre" type="color" value={inkColor} onChange={(event) => {
            setInkColor(event.target.value); applyCleanup(threshold, event.target.value);
          }} />
        </label>
        <label>Seuil de nettoyage
          <input aria-label="Seuil de nettoyage" type="range" min="5" max="70" value={threshold} onChange={(event) => {
            const value = Number(event.target.value); setThreshold(value); applyCleanup(value);
          }} />
          <output>{threshold}</output>
        </label>
        <button type="button" className="quiet-button" onClick={() => {
          setThreshold(22); setInkColor("#181918"); applyCleanup(22, "#181918");
        }} disabled={status !== "ready"}>Réinitialiser</button>
      </div>
      <div className="signature-image-preview">
        <canvas ref={canvasRef} aria-label="Aperçu de la signature détourée" />
        {status === "idle" && <span>Aperçu de la signature</span>}
      </div>
      <p role="status" aria-live="polite" className={status === "error" ? "signature-error" : "signature-studio-note"}>{message}</p>
      <button type="button" className="primary-button" onClick={download} disabled={status !== "ready"}>Exporter la signature en PNG transparent</button>
      <p className="signature-studio-note">Cette image est un actif graphique réutilisable. Elle ne constitue pas une preuve d’identité ni une signature électronique qualifiée. Conservez l’original.</p>
    </section>
  );
}
