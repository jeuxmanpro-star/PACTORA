"use client";

import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { compositeMatte, refineMatte } from "@/lib/image-matte";

const MAX_PIXELS = 16_000_000;

function makeImageData(data: Uint8ClampedArray, width: number, height: number): ImageData {
  const imageData = new ImageData(width, height);
  imageData.data.set(data);
  return imageData;
}
const MAX_BYTES = 20 * 1024 * 1024;

type RemovalMode = "smart" | "color" | "keep";
type BrushMode = "erase" | "restore";
type BatchResult = { name: string; blob: Blob };

export function BackgroundRemovalStudio() {
  const [fileName, setFileName] = useState("");
  const [mode, setMode] = useState<RemovalMode>("smart");
  const [brushMode, setBrushMode] = useState<BrushMode>("erase");
  const [brushSize, setBrushSize] = useState(36);
  const [tolerance, setTolerance] = useState(36);
  const [previewBackground, setPreviewBackground] = useState("#f8fafc");
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchResults, setBatchResults] = useState<BatchResult[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState("");
  const [hasResult, setHasResult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("Importez une image pour commencer.");
  const [error, setError] = useState("");
  const [engine, setEngine] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const originalRef = useRef<ImageData | null>(null);
  const resultRef = useRef<ImageData | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const fileRef = useRef<File | null>(null);

  function loadImage(file: File) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > MAX_BYTES) {
      setError("Choisissez une image PNG, JPEG ou WebP de 20 Mo maximum.");
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (image.width * image.height)));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d", { willReadFrequently: true });
      if (!canvas || !context) {
        setError("Canvas indisponible dans ce navigateur.");
        return;
      }
      canvas.width = width;
      canvas.height = height;
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      originalRef.current = context.getImageData(0, 0, width, height);
      resultRef.current = null;
      imageRef.current = image;
      fileRef.current = file;
      setFileName(file.name);
        setHasResult(false);
      setEngine("");
      setError("");
      setProgress("");
      setMessage("Image prête. Lancez le détourage intelligent ou choisissez un fond uni.");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Impossible de lire cette image.");
    };
    image.src = url;
  }

  async function removeWithModel() {
    const file = fileRef.current;
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!file || !image || !canvas || busy || batchBusy) return;
    setBusy(true);
    setError("");
    setProgress("Préparation du moteur de segmentation…");
    setMessage("Le premier traitement télécharge le modèle léger, ensuite il est conservé dans le cache du navigateur.");
    const startedAt = performance.now();
    try {
      const { removeBackground } = await import("@bg0/browser");
      const result = await removeBackground(file, {
        quality: "quality",
        onProgress: (event) => {
          const percent = Math.round(event.progress * 100);
          setProgress(`${event.message} · ${percent} %`);
        },
      });
      const resultUrl = URL.createObjectURL(result.blob);
      try {
        const cutout = new Image();
        await new Promise<void>((resolve, reject) => {
          cutout.onload = () => resolve();
          cutout.onerror = () => reject(new Error("Le résultat du détourage ne peut pas être affiché."));
          cutout.src = resultUrl;
        });
        canvas.width = cutout.naturalWidth;
        canvas.height = cutout.naturalHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas indisponible dans ce navigateur.");
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(cutout, 0, 0, canvas.width, canvas.height);
        resultRef.current = context.getImageData(0, 0, canvas.width, canvas.height);

        const sourceCanvas = document.createElement("canvas");
        sourceCanvas.width = canvas.width;
        sourceCanvas.height = canvas.height;
        const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
        if (!sourceContext) throw new Error("Impossible de préparer l’image originale.");
        sourceContext.drawImage(image, 0, 0, canvas.width, canvas.height);
        originalRef.current = sourceContext.getImageData(0, 0, canvas.width, canvas.height);
        setHasResult(true);
        setEngine("Segmentation locale");
        setMessage(`Détourage intelligent terminé en ${((performance.now() - startedAt) / 1000).toFixed(1)} s. ${canvas.width} × ${canvas.height} px. Utilisez les pinceaux pour corriger les contours.`);
        setProgress("");
      } finally {
        URL.revokeObjectURL(resultUrl);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le détourage intelligent a échoué. Essayez le mode couleur.");
      setProgress("");
    } finally {
      setBusy(false);
    }
  }

  function sampleAndRemove(event: ReactMouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const original = originalRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !context || !original) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((event.clientX - rect.left) * canvas.width / rect.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((event.clientY - rect.top) * canvas.height / rect.height)));
    const offset = (y * canvas.width + x) * 4;
    const target: [number, number, number] = [original.data[offset], original.data[offset + 1], original.data[offset + 2]];
    const data = new Uint8ClampedArray(original.data);
    const width = canvas.width, height = canvas.height, total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let read = 0, write = 0;
    const matches = (pixel: number) => {
      const i = pixel * 4;
      const dr = data[i] - target[0], dg = data[i + 1] - target[1], db = data[i + 2] - target[2];
      return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance * 1.732;
    };
    const push = (pixel: number) => {
      if (pixel < 0 || pixel >= total || visited[pixel] || !matches(pixel)) return;
      visited[pixel] = 1;
      queue[write++] = pixel;
    };
    for (let xx = 0; xx < width; xx++) { push(xx); push((height - 1) * width + xx); }
    for (let yy = 1; yy < height - 1; yy++) { push(yy * width); push(yy * width + width - 1); }
    while (read < write) {
      const pixel = queue[read++];
      data[pixel * 4 + 3] = 0;
      const px = pixel % width;
      if (px > 0) push(pixel - 1);
      if (px < width - 1) push(pixel + 1);
      if (pixel >= width) push(pixel - width);
      if (pixel < total - width) push(pixel + width);
    }
    const next = new ImageData(data, width, height);
    context.putImageData(next, 0, 0);
    resultRef.current = next;
    setHasResult(true);
    setEngine("Algorithme couleur");
    setError("");
    setMessage(`${write.toLocaleString("fr-FR")} pixels connectés au bord rendus transparents. Ajustez la tolérance si nécessaire.`);
  }

  function sampleAndKeep(event: ReactMouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const original = originalRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !context || !original) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((event.clientX - rect.left) * canvas.width / rect.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((event.clientY - rect.top) * canvas.height / rect.height)));
    const start = (y * canvas.width + x);
    const startOffset = start * 4;
    const target: [number, number, number] = [original.data[startOffset], original.data[startOffset + 1], original.data[startOffset + 2]];
    const width = canvas.width, height = canvas.height, total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let read = 0, write = 0;
    const matches = (pixel: number) => {
      const i = pixel * 4;
      const dr = original.data[i] - target[0], dg = original.data[i + 1] - target[1], db = original.data[i + 2] - target[2];
      return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance * 1.732;
    };
    const push = (pixel: number) => {
      if (pixel < 0 || pixel >= total || visited[pixel] || !matches(pixel)) return;
      visited[pixel] = 1;
      queue[write++] = pixel;
    };
    push(start);
    while (read < write) {
      const pixel = queue[read++];
      const px = pixel % width;
      if (px > 0) push(pixel - 1);
      if (px < width - 1) push(pixel + 1);
      if (pixel >= width) push(pixel - width);
      if (pixel < total - width) push(pixel + width);
    }
    const data = new Uint8ClampedArray(original.data);
    for (let pixel = 0; pixel < total; pixel += 1) data[pixel * 4 + 3] = visited[pixel] ? 255 : 0;
    const selected = new ImageData(data, width, height);
    resultRef.current = selected;
    context.putImageData(selected, 0, 0);
    setHasResult(true);
    setEngine("Sélection locale par couleur");
    setError("");
    setMessage(`${write.toLocaleString("fr-FR")} pixels connectés conservés. Ajustez la tolérance ou corrigez le contour au pinceau.`);
  }

  function refineEdges() {
    const canvas = canvasRef.current;
    const original = originalRef.current;
    const result = resultRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !original || !result || !context) return;
    const refined = refineMatte(original.data, result.data, canvas.width, canvas.height, {
      radius: 2,
      edgeStrength: 0.35,
      defringeStrength: 0.72,
    });
    const updated = makeImageData(refined, canvas.width, canvas.height);
    resultRef.current = updated;
    context.putImageData(updated, 0, 0);
    setMessage("Masque affiné : transition alpha lissée et halos de couleur atténués. Vérifiez les contours avant export.");
  }

  function exportJpeg() {
    const canvas = canvasRef.current;
    const result = resultRef.current;
    if (!canvas || !result || !hasResult) return;
    const hex = previewBackground.replace("#", "");
    const color: [number, number, number] = [
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
    ];
    const flattened = compositeMatte(result.data, color);
    const output = document.createElement("canvas");
    output.width = canvas.width;
    output.height = canvas.height;
    const context = output.getContext("2d");
    if (!context) { setError("Impossible de préparer l’export avec arrière-plan."); return; }
    context.putImageData(makeImageData(flattened, output.width, output.height), 0, 0);
    output.toBlob((blob) => {
      if (!blob) { setError("L’export JPEG a échoué."); return; }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `pactora-${fileName.replace(/\\.[^.]+$/, "") || "detourage"}-fond.jpg`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/jpeg", 0.92);
  }

  function paint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const original = originalRef.current;
    const result = resultRef.current;
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!canvas || !original || !result || !context) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (event.clientX - rect.left) * canvas.width / rect.width;
    const cy = (event.clientY - rect.top) * canvas.height / rect.height;
    const radius = brushSize * Math.max(canvas.width / rect.width, canvas.height / rect.height);
    const left = Math.max(0, Math.floor(cx - radius));
    const right = Math.min(canvas.width - 1, Math.ceil(cx + radius));
    const top = Math.max(0, Math.floor(cy - radius));
    const bottom = Math.min(canvas.height - 1, Math.ceil(cy + radius));
    const next = new Uint8ClampedArray(result.data);
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const distance = Math.hypot(x - cx, y - cy);
        if (distance > radius) continue;
        const edge = Math.max(0, Math.min(1, (radius - distance) / Math.max(1, radius * 0.22)));
        const smooth = edge * edge * (3 - 2 * edge);
        const i = (y * canvas.width + x) * 4;
        if (brushMode === "erase") {
          next[i + 3] = Math.round(next[i + 3] * (1 - smooth));
        } else {
          next[i] = original.data[i];
          next[i + 1] = original.data[i + 1];
          next[i + 2] = original.data[i + 2];
          next[i + 3] = Math.max(next[i + 3], Math.round(original.data[i + 3] * smooth));
        }
      }
    }
    const updated = new ImageData(next, canvas.width, canvas.height);
    resultRef.current = updated;
    context.putImageData(updated, 0, 0);
  }

  async function processBatch() {
    if (!batchFiles.length || batchBusy) return;
    setBatchBusy(true);
    setBatchResults([]);
    setBatchProgress("Chargement du moteur de segmentation…");
    setError("");
    const results: BatchResult[] = [];
    const failures: string[] = [];
    try {
      const { removeBackground } = await import("@bg0/browser");
      for (let index = 0; index < batchFiles.length; index += 1) {
        const file = batchFiles[index];
        setBatchProgress(`Traitement de ${index + 1}/${batchFiles.length} : ${file.name}`);
        let sourceBitmap: ImageBitmap | null = null;
        let cutoutBitmap: ImageBitmap | null = null;
        try {
          sourceBitmap = await createImageBitmap(file);
          if (sourceBitmap.width * sourceBitmap.height > MAX_PIXELS) {
            throw new Error("Image supérieure à 16 mégapixels.");
          }
          const result = await removeBackground(file, { quality: "quality" });
          cutoutBitmap = await createImageBitmap(result.blob);
          const canvas = document.createElement("canvas");
          canvas.width = cutoutBitmap.width;
          canvas.height = cutoutBitmap.height;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("Canvas indisponible.");
          context.drawImage(sourceBitmap, 0, 0, canvas.width, canvas.height);
          const sourceData = context.getImageData(0, 0, canvas.width, canvas.height);
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(cutoutBitmap, 0, 0, canvas.width, canvas.height);
          const cutoutData = context.getImageData(0, 0, canvas.width, canvas.height);
          const refined = refineMatte(sourceData.data, cutoutData.data, canvas.width, canvas.height, {
            radius: 2, edgeStrength: 0.35, defringeStrength: 0.72,
          });
          const refinedImageData = context.createImageData(canvas.width, canvas.height);
          refinedImageData.data.set(refined);
          context.putImageData(refinedImageData, 0, 0);
          const outputBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
          if (!outputBlob) throw new Error("Export PNG impossible.");
          results.push({ name: `${file.name.replace(/\\.[^.]+$/, "")}-detoure.png`, blob: outputBlob });
        } catch (cause) {
          failures.push(`${file.name} : ${cause instanceof Error ? cause.message : "échec du traitement"}`);
        } finally {
          sourceBitmap?.close();
          cutoutBitmap?.close();
        }
      }
      setBatchResults(results);
      setBatchProgress(`${results.length} image(s) traitée(s) sur ${batchFiles.length}.`);
      if (failures.length) setError(failures.join(" · "));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le traitement par lots a échoué.");
      setBatchProgress("");
    } finally {
      setBatchBusy(false);
    }
  }

  function downloadBatchResult(result: BatchResult) {
    const url = URL.createObjectURL(result.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    const canvas = canvasRef.current;
    const original = originalRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !original) return;
    context.putImageData(original, 0, 0);
    resultRef.current = null;
    setHasResult(false);
    setEngine("");
    setMessage("Image restaurée. Vous pouvez recommencer le détourage.");
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas || !hasResult) return;
    canvas.toBlob((blob) => {
      if (!blob) { setError("L’export PNG a échoué."); return; }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `pactora-${fileName.replace(/\.[^.]+$/, "") || "detourage"}-transparent.png`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return (
    <section className="workspace-section space-y-5">
      <div className="file-card space-y-4 p-5">
        <div>
          <p className="eyebrow">PACTORA IMAGE STUDIO</p>
          <h2 className="text-xl font-semibold">Détourage intelligent et retouche de masque</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Segmentation locale par modèle BiRefNet, correction manuelle des contours et détourage classique par couleur. Vos images restent dans le navigateur.</p>
        </div>
        <label className="button-primary inline-flex cursor-pointer">
          {fileName ? "Changer d’image" : "Importer une image"}
          <input id="pactora-bg-file" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; if (file) loadImage(file); }} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={mode === "smart" ? "primary-button" : "quiet-button"} onClick={() => { setMode("smart"); setMessage("Mode intelligent : le modèle détecte le sujet et calcule un masque de transparence."); }}>Détourage intelligent</button>
          <button type="button" className={mode === "color" ? "primary-button" : "quiet-button"} onClick={() => { setMode("color"); setMessage("Mode couleur : cliquez sur une zone de fond uniforme reliée aux bords pour la rendre transparente."); }}>Supprimer un fond uni</button>
          <button type="button" className={mode === "keep" ? "primary-button" : "quiet-button"} onClick={() => { setMode("keep"); setMessage("Sélection locale : cliquez sur la zone de couleur à conserver. Les zones connectées de couleur similaire seront gardées."); }}>Sélection locale par clic</button>
        </div>
        {mode === "smart" ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--muted)]">Segmentation par modèle dans le navigateur · le moteur et ses poids sont téléchargés lors de la première utilisation puis peuvent être mis en cache.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="primary-button" disabled={!fileName || busy || batchBusy} onClick={() => void removeWithModel()}>{busy ? "Détourage en cours…" : "Lancer le détourage intelligent"}</button>
            </div>
            {hasResult ? (
              <div className="space-y-3 rounded-xl border border-[var(--line)] p-3">
                <p className="text-sm font-medium">Corriger les contours</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={brushMode === "erase" ? "primary-button" : "quiet-button"} onClick={() => setBrushMode("erase")}>Effacer le fond</button>
                  <button type="button" className={brushMode === "restore" ? "primary-button" : "quiet-button"} onClick={() => setBrushMode("restore")}>Restaurer le sujet</button>
                </div>
                <label className="block text-sm">Taille du pinceau : {brushSize} px<input className="mt-2 w-full" type="range" min="4" max="140" value={brushSize} onChange={(event) => setBrushSize(Number(event.target.value))} /></label>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block text-sm">Tolérance : {tolerance}<input className="mt-2 w-full" type="range" min="5" max="110" value={tolerance} onChange={(event) => setTolerance(Number(event.target.value))} /></label>
            <p className="text-xs text-[var(--muted)]">{mode === "color" ? "Cliquez sur la couleur du fond : les zones similaires reliées aux bords seront supprimées." : "Cliquez sur la zone du sujet à conserver : les pixels similaires et connectés seront sélectionnés."}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="quiet-button" type="button" disabled={!fileName || busy} onClick={reset}>Réinitialiser</button>
          <button className="quiet-button" type="button" disabled={!hasResult || busy} onClick={refineEdges}>Raffiner l’alpha et les halos</button>
          <button className="primary-button" type="button" disabled={!hasResult || busy} onClick={exportPng}>Exporter PNG transparent</button>
          <button className="quiet-button" type="button" disabled={!hasResult || busy} onClick={exportJpeg}>Exporter avec fond (.jpg)</button>
        </div>
        {progress ? <p className="text-sm" role="status" aria-live="polite">{progress}</p> : null}
        {engine ? <p className="text-xs text-[var(--muted)]">Moteur utilisé : {engine}</p> : null}
        {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
        <p className="text-sm text-[var(--muted)]" role="status" aria-live="polite">{message}</p>
      </div>


      <div className="file-card flex flex-wrap items-center gap-3 p-4">
        <label className="text-sm font-medium" htmlFor="pactora-preview-background">Arrière-plan de prévisualisation et d’export JPEG</label>
        <input id="pactora-preview-background" type="color" value={previewBackground} onChange={(event) => setPreviewBackground(event.target.value)} aria-label="Choisir un arrière-plan personnalisé" />
        <span className="text-xs text-[var(--muted)]">Le PNG conserve la transparence ; le JPEG utilise cette couleur.</span>
      </div>

      <div className="file-card space-y-3 p-4">
        <div>
          <h3 className="font-semibold">Traitement par lots</h3>
          <p className="text-xs text-[var(--muted)]">Jusqu’à 8 images PNG, JPEG ou WebP, traitées localement. Chaque résultat reste téléchargeable séparément.</p>
        </div>
        <input
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="form-input"
          disabled={batchBusy}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            const valid = selected.filter((item) => ["image/png", "image/jpeg", "image/webp"].includes(item.type) && item.size <= MAX_BYTES).slice(0, 8);
            setBatchFiles(valid);
            setBatchResults([]);
            setBatchProgress("");
            if (valid.length !== selected.length) setError("Le lot est limité à 8 images PNG, JPEG ou WebP de 20 Mo maximum chacune.");
          }}
        />
        <button type="button" className="primary-button" disabled={!batchFiles.length || batchBusy || busy} onClick={() => void processBatch()}>
          {batchBusy ? "Traitement du lot…" : `Détourer ${batchFiles.length} image(s)`}
        </button>
        {batchProgress ? <p className="text-sm" role="status" aria-live="polite">{batchProgress}</p> : null}
        {batchResults.length ? <ul className="space-y-2">{batchResults.map((result) => (
          <li key={result.name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{result.name}</span>
            <button type="button" className="quiet-button" onClick={() => downloadBatchResult(result)}>Télécharger PNG</button>
          </li>
        ))}</ul> : null}
      </div>
      <div className="file-card flex min-h-[360px] items-center justify-center overflow-hidden p-4" style={{ backgroundColor: previewBackground, backgroundImage: "linear-gradient(45deg,#e7e9ef 25%,transparent 25%),linear-gradient(-45deg,#e7e9ef 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e7e9ef 75%),linear-gradient(-45deg,transparent 75%,#e7e9ef 75%)", backgroundSize: "20px 20px", backgroundPosition: "0 0,0 10px,10px -10px,-10px 0" }}>
        <canvas
          ref={canvasRef}
          onClick={mode === "color" ? sampleAndRemove : mode === "keep" ? sampleAndKeep : undefined}
          onPointerDown={(event) => { if (mode === "smart" && hasResult) { event.currentTarget.setPointerCapture(event.pointerId); paint(event); } }}
          onPointerMove={(event) => { if (mode === "smart" && hasResult && event.buttons === 1) paint(event); }}
          className={fileName ? "h-auto max-h-[72vh] max-w-full touch-none cursor-crosshair object-contain" : "hidden"}
        />
        {!fileName ? <p className="text-sm text-[var(--muted)]">L’aperçu de votre image apparaîtra ici.</p> : null}
      </div>
      <p className="text-xs text-[var(--muted)]">La première utilisation nécessite le téléchargement du modèle de segmentation. Le traitement de l’image se fait ensuite sur l’appareil. La taille de sortie peut être limitée par les capacités du navigateur, notamment sur certains appareils mobiles.</p>
    </section>
  );
}
