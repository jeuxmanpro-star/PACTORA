"use client";

import { useRef, useState } from "react";
import { removeSignaturePaper } from "@/lib/signature-image";

type StudioStatus = "idle" | "ready" | "error";

/**
 * Client-side signature photo cleanup. Processing stays in the browser:
 * the source photo is not uploaded by this component.
 */
export function SignatureImageStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<StudioStatus>("idle");
  const [message, setMessage] = useState("Importez une photo nette de votre signature.");
  const [inkColor, setInkColor] = useState("#181918");
  const [threshold, setThreshold] = useState(22);
  const [fileName, setFileName] = useState("signature-pactora.png");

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
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const rgb = inkColor.match(/[a-f\d]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [24, 25, 24];
      const cleaned = removeSignaturePaper(pixels.data, canvas.width, canvas.height, {
        threshold, inkColor: [rgb[0], rgb[1], rgb[2]],
      });
      pixels.data.set(cleaned.pixels);
      context.putImageData(pixels, 0, 0);
      setFileName((file.name.replace(/\.[^.]+$/, "") || "signature") + "-pactora.png");
      setStatus("ready");
      setMessage(cleaned.inkPixels ? "Fond supprimé. Vérifiez les traits avant l'export." : "Aucun trait détecté. Essayez une photo plus contrastée.");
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
      <h2 id="signature-studio-title">Nettoyer une signature importée</h2>
      <p>Transformez une photo de signature sur papier en PNG transparent, sans envoyer la photo à un serveur.</p>
    </div>
    <label className="signature-upload">
      <span>Choisir une photo (PNG, JPG, WebP · 12 Mio max.)</span>
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void processFile(event.target.files?.[0])}/>
    </label>
    <div className="signature-studio-controls">
      <label>Couleur de l'encre <input aria-label="Couleur de l'encre" type="color" value={inkColor} onChange={(event) => setInkColor(event.target.value)}/></label>
      <label>Seuil de nettoyage <input aria-label="Seuil de nettoyage" type="range" min="5" max="70" value={threshold} onChange={(event) => setThreshold(Number(event.target.value))}/><output>{threshold}</output></label>
      <button type="button" className="quiet-button" onClick={() => setMessage("Réimportez la photo après modification des réglages pour relancer le traitement.")}>Appliquer les réglages au prochain import</button>
    </div>
    <div className="signature-preview" aria-label="Aperçu sur fond quadrillé">
      <canvas ref={canvasRef} aria-label="Signature détourée" />
      {status === "idle" && <span>Aperçu de la signature</span>}
    </div>
    <p role="status" aria-live="polite" className={status === "error" ? "signature-error" : "signature-status"}>{message}</p>
    <button type="button" className="primary-button" onClick={download} disabled={status !== "ready"}>Télécharger la signature PNG</button>
    <p className="signature-studio-note">Le résultat est une image de signature, pas une preuve d'identité ni une signature électronique qualifiée. Conservez l'original et vérifiez le rendu avant de l'utiliser.</p>
  </section>;
}
