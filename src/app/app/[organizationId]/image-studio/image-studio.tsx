"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
type ExportFormat = "png" | "jpeg" | "webp";

export function ImageStudio() {
  const [source, setSource] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [message, setMessage] = useState("");
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  const filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage("Choisissez un fichier image valide.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage("L’image dépasse la limite de 25 Mo.");
      return;
    }
    setSource(file);
    setSourceUrl(URL.createObjectURL(file));
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setMessage("Image chargée. Ajustez son rendu puis exportez votre création.");
  }

  function resetAdjustments() {
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setMessage("Les réglages ont été réinitialisés.");
  }

  function downloadEditedImage() {
    const image = imageRef.current;
    if (!image || !image.complete || !image.naturalWidth) {
      setMessage("Attendez que l’image soit entièrement chargée.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setMessage("Votre navigateur ne permet pas de préparer cet export.");
      return;
    }
    context.filter = filter;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const mime = format === "jpeg" ? "image/jpeg" : `image/${format}`;
    canvas.toBlob((blob) => {
      if (!blob) {
        setMessage("L’export a échoué. Essayez le format PNG.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `pactora-image-retouchee.${format === "jpeg" ? "jpg" : format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Votre image retouchée a été exportée.");
    }, mime, format === "jpeg" ? 0.92 : undefined);
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="file-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-semibold">Atelier image PACTORA</h2>
          <p className="mt-1 text-sm">Retouches locales dans le navigateur · PNG, JPEG et WebP · 25 Mo maximum.</p>
        </div>
        <label className="button-primary cursor-pointer">
          Choisir une image
          <input className="sr-only" type="file" accept="image/*" onChange={selectImage} />
        </label>
      </div>
      {message ? <p className="text-sm" role="status" aria-live="polite">{message}</p> : null}
      {sourceUrl ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="file-card flex min-h-[420px] items-center justify-center overflow-hidden p-4">
            <img ref={imageRef} src={sourceUrl} alt={source?.name ?? "Image à retoucher"}
              onLoad={() => setMessage("Image prête. Les réglages sont appliqués en direct.")}
              className="max-h-[680px] max-w-full object-contain" style={{ filter }} />
          </div>
          <aside className="file-card space-y-5 p-4">
            <div><h3 className="font-semibold">Réglages de l’image</h3><p className="mt-1 text-xs opacity-70">Les originaux restent intacts.</p></div>
            <label className="block text-sm"><span className="flex justify-between"><span>Luminosité</span><strong>{brightness}%</strong></span><input className="mt-2 w-full" type="range" min="0" max="200" value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} /></label>
            <label className="block text-sm"><span className="flex justify-between"><span>Contraste</span><strong>{contrast}%</strong></span><input className="mt-2 w-full" type="range" min="0" max="200" value={contrast} onChange={(e) => setContrast(Number(e.target.value))} /></label>
            <label className="block text-sm"><span className="flex justify-between"><span>Saturation</span><strong>{saturation}%</strong></span><input className="mt-2 w-full" type="range" min="0" max="200" value={saturation} onChange={(e) => setSaturation(Number(e.target.value))} /></label>
            <button className="quiet-button w-full" type="button" onClick={resetAdjustments}>Réinitialiser les réglages</button>
            <label className="block text-sm">Format d’export<select className="mt-2 w-full rounded-lg border p-2" value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}><option value="png">PNG — qualité sans perte</option><option value="jpeg">JPEG — fichier optimisé</option><option value="webp">WebP — format moderne</option></select></label>
            <button className="button-primary w-full" type="button" onClick={downloadEditedImage}>Exporter l’image</button>
          </aside>
        </div>
      ) : (
        <div className="file-card p-10 text-center"><p className="font-semibold">Votre espace de création vous attend</p><p className="mt-2 text-sm">Importez une image pour régler la luminosité, le contraste et la saturation, puis exporter le résultat.</p></div>
      )}
    </section>
  );
}
