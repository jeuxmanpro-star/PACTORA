"use client";

import { useEffect, useRef, useState } from "react";

const MAX_PIXELS = 16_000_000;
const MAX_BYTES = 20 * 1024 * 1024;

export function BackgroundRemovalStudio() {
  const [source, setSource] = useState<string | null>(null);
  const [tolerance, setTolerance] = useState(36);
  const [background, setBackground] = useState<[number, number, number] | null>(null);
  const [message, setMessage] = useState("Importez une image, puis cliquez sur sa couleur de fond.");
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const originalRef = useRef<ImageData | null>(null);

  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);

  function loadImage(file: File) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > MAX_BYTES) {
      setError("Choisissez une image PNG, JPEG ou WebP de 20 Mo maximum."); return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (image.width * image.height)));
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d", { willReadFrequently: true });
      if (!canvas || !context) { URL.revokeObjectURL(url); setError("Canvas indisponible dans ce navigateur."); return; }
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      originalRef.current = context.getImageData(0, 0, canvas.width, canvas.height);
      setSource((old) => { if (old) URL.revokeObjectURL(old); return url; });
      setBackground(null); setError(""); setMessage("Image prête. Cliquez sur une zone de fond uniforme pour la rendre transparente.");
    };
    image.onerror = () => { URL.revokeObjectURL(url); setError("Impossible de lire cette image."); };
    image.src = url;
  }

  function sampleAndRemove(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current; const original = originalRef.current;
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
      visited[pixel] = 1; queue[write++] = pixel;
    };
    for (let xx = 0; xx < width; xx++) { push(xx); push((height - 1) * width + xx); }
    for (let yy = 1; yy < height - 1; yy++) { push(yy * width); push(yy * width + width - 1); }
    while (read < write) {
      const pixel = queue[read++]; data[pixel * 4 + 3] = 0;
      const px = pixel % width;
      if (px > 0) push(pixel - 1);
      if (px < width - 1) push(pixel + 1);
      if (pixel >= width) push(pixel - width);
      if (pixel < total - width) push(pixel + width);
    }
    context.putImageData(new ImageData(data, width, height), 0, 0);
    setBackground(target); setError("");
    setMessage(`${write.toLocaleString("fr-FR")} pixels de fond rendus transparents. Ajustez la tolérance ou cliquez sur une autre zone si nécessaire.`);
  }

  function reset() {
    const canvas = canvasRef.current, original = originalRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context && original) context.putImageData(original, 0, 0);
    setBackground(null); setMessage("Image restaurée. Sélectionnez une autre couleur de fond.");
  }

  function exportPng() {
    const canvas = canvasRef.current;
    if (!canvas || !background) return;
    canvas.toBlob((blob) => {
      if (!blob) { setError("L’export PNG a échoué."); return; }
      const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
      anchor.href = url; anchor.download = "pactora-fond-transparent.png"; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  return <section className="workspace-section grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.65fr)]">
    <div className="file-card space-y-4 p-5">
      <div><h2 className="font-semibold">Détourage par couleur</h2><p className="mt-1 text-sm text-[var(--muted)]">Sélectionnez la couleur du fond : les pixels similaires reliés aux bords deviennent transparents. Le traitement reste local.</p></div>
      <label className="button-primary inline-flex cursor-pointer">Importer une image<input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; e.currentTarget.value = ""; if (file) loadImage(file); }} /></label>
      <label className="block text-sm">Tolérance : {tolerance}<input className="mt-2 w-full" type="range" min="5" max="110" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} /></label>
      {background ? <div className="flex items-center gap-2 text-xs"><span className="h-5 w-5 rounded border" style={{ backgroundColor: `rgb(${background.join(",")})` }} /> Couleur sélectionnée</div> : null}
      <div className="flex flex-wrap gap-2"><button className="quiet-button" type="button" disabled={!source || !background} onClick={reset}>Réinitialiser</button><button className="button-primary" type="button" disabled={!source || !background} onClick={exportPng}>Exporter PNG transparent</button></div>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}<p className="text-sm text-[var(--muted)]" role="status" aria-live="polite">{message}</p>
    </div>
    <div className="file-card flex min-h-[340px] items-center justify-center overflow-hidden p-4" style={{ backgroundImage: "linear-gradient(45deg,#e7e9ef 25%,transparent 25%),linear-gradient(-45deg,#e7e9ef 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e7e9ef 75%),linear-gradient(-45deg,transparent 75%,#e7e9ef 75%)", backgroundSize: "20px 20px", backgroundPosition: "0 0,0 10px,10px -10px,-10px 0" }}>
      <canvas ref={canvasRef} onClick={sampleAndRemove} className={source ? "h-auto max-h-[70vh] max-w-full cursor-crosshair object-contain" : "hidden"} />
      {!source ? <p className="text-sm text-[var(--muted)]">L’aperçu apparaîtra ici.</p> : null}
    </div>
    <p className="text-xs text-[var(--muted)] lg:col-span-2">Cette méthode convient aux fonds unis ou proches d’une couleur unique. Pour les portraits, cheveux et scènes complexes, un modèle IA de segmentation sera nécessaire.</p>
  </section>;
}
