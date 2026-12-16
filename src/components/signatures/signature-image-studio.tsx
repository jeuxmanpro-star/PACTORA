"use client";

import { useRef, useState } from "react";
import { removeSignaturePaper } from "@/lib/signature-image";
import styles from "./signature-studio.module.css";

type StudioStatus = "idle" | "ready" | "error";
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;

export function SignatureImageStudio() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sourceRef = useRef<{ data: ImageData; width: number; height: number } | null>(null);
  const [status, setStatus] = useState<StudioStatus>("idle");
  const [message, setMessage] = useState("Importez une photo nette de votre signature.");
  const [inkColor, setInkColor] = useState("#17191d");
  const [threshold, setThreshold] = useState(22);
  const [fileName, setFileName] = useState("signature-pactora.png");

  function applyCleanup(nextThreshold = threshold, nextColor = inkColor) {
    const source = sourceRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!source || !canvas || !context) return;
    const rgb = nextColor.match(/[a-f\d]{2}/gi)?.map((part) => parseInt(part, 16)) ?? [23, 25, 29];
    const cleaned = removeSignaturePaper(source.data.data, source.width, source.height, {
      threshold: nextThreshold, inkColor: [rgb[0], rgb[1], rgb[2]],
    });
    context.putImageData(new ImageData(new Uint8ClampedArray(cleaned.pixels), source.width, source.height), 0, 0);
    setStatus("ready");
    setMessage(cleaned.inkPixels
      ? "Fond supprimé. Vérifiez le résultat avant l’export."
      : "Aucun trait détecté. Essayez une photo plus contrastée.");
  }

  async function processFile(file?: File) {
    if (!file) return;
    setStatus("idle");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setStatus("error"); setMessage("Formats acceptés : PNG, JPG et WebP."); return;
    }
    if (file.size < 1 || file.size > MAX_BYTES) {
      setStatus("error"); setMessage("La photo doit peser 12 Mio maximum."); return;
    }
    try {
      if (typeof createImageBitmap !== "function") throw new Error("L’import d’image n’est pas pris en charge par ce navigateur.");
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 6000 || bitmap.height > 6000 || bitmap.width * bitmap.height > MAX_PIXELS) {
        bitmap.close();
        throw new Error("Image trop grande. Limite : 20 mégapixels.");
      }
      const canvas = canvasRef.current;
      if (!canvas) { bitmap.close(); return; }
      canvas.width = bitmap.width; canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) { bitmap.close(); throw new Error("Canvas non disponible dans ce navigateur."); }
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      sourceRef.current = { data: context.getImageData(0, 0, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
      setFileName(`${file.name.replace(/\.[^.]+$/, "") || "signature"}-pactora.png`);
      applyCleanup();
    } catch (cause) {
      setStatus("error");
      setMessage(cause instanceof Error ? cause.message : "Impossible de traiter cette image.");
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

  return (
    <section className={styles.studio} aria-labelledby="signature-image-title">
      <header className={styles.heading}>
        <p className="eyebrow">ATELIER DE SIGNATURE</p>
        <h2 id="signature-image-title">Détourer une photo de signature</h2>
        <p>Le traitement est effectué dans votre navigateur : la photo originale n’est pas téléversée.</p>
      </header>
      <label className={styles.upload}>
        <span>Importer une photo (PNG, JPG ou WebP · 12 Mio maximum)</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { void processFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
      </label>
      <div className={styles.controls}>
        <label>Couleur de l’encre <input type="color" value={inkColor} onChange={(event) => { const value = event.target.value; setInkColor(value); applyCleanup(threshold, value); }} /></label>
        <label>Seuil de nettoyage <input type="range" min="5" max="70" value={threshold} onChange={(event) => { const value = Number(event.target.value); setThreshold(value); applyCleanup(value); }} /><output>{threshold}</output></label>
        <button type="button" className="quiet-button" onClick={() => { setThreshold(22); setInkColor("#17191d"); applyCleanup(22, "#17191d"); }}>Réinitialiser</button>
      </div>
      <div className={styles.preview}>
        <canvas ref={canvasRef} aria-label="Aperçu de la signature détourée" />
        {status === "idle" && <span>Aperçu de la signature</span>}
      </div>
      <p role="status" aria-live="polite" className={status === "error" ? styles.error : styles.status}>{message}</p>
      <button type="button" className="primary-button" onClick={download} disabled={status !== "ready"}>Exporter la signature PNG</button>
      <p className={styles.note}>L’export produit une image réutilisable, pas une preuve d’identité ni une signature électronique qualifiée. Conservez le document original.</p>
    </section>
  );
}
