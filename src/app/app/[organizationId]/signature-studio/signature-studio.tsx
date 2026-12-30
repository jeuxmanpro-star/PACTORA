"use client";

import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from "react";

type Point = { x: number; y: number; pressure: number };
type Stroke = { points: Point[]; color: string; width: number };

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_SAVED_BYTES = 8 * 1024 * 1024;

export function SignatureStudio({ organizationId }: { organizationId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStroke = useRef<Stroke | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState("#17213c");
  const [width, setWidth] = useState(4);
  const [importedImage, setImportedImage] = useState<string | null>(null);
  const [signatureName, setSignatureName] = useState("Signature personnelle");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [savedSignatures, setSavedSignatures] = useState<Array<{ id: string; name: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }>>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryError, setLibraryError] = useState("");
  const [loadingSignatureId, setLoadingSignatureId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadSavedSignatures() {
      setLibraryLoading(true);
      setLibraryError("");
      try {
        const response = await fetch("/api/organizations/" + organizationId + "/document-assets", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const result = await response.json() as {
          error?: string;
          assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }>;
        };
        if (!response.ok) throw new Error(result.error || "Impossible de charger les signatures enregistrées.");
        if (active) setSavedSignatures((result.assets ?? []).filter((asset) =>
          asset.category === "signature" && asset.mimeType.startsWith("image/") && asset.url,
        ));
      } catch (cause) {
        if (active) setLibraryError(cause instanceof Error ? cause.message : "Chargement des signatures impossible.");
      } finally {
        if (active) setLibraryLoading(false);
      }
    }
    void loadSavedSignatures();
    return () => { active = false; };
  }, [organizationId]);

  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * event.currentTarget.width / rect.width,
      y: (event.clientY - rect.top) * event.currentTarget.height / rect.height,
      pressure: event.pressure > 0 ? event.pressure : 0.5,
    };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(event.pointerId);
    const p = point(event);
    activeStroke.current = { points: [p], color, width };
    setImportedImage(null);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, width / 2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const stroke = activeStroke.current;
    if (!stroke) return;
    event.preventDefault();
    const p = point(event);
    stroke.points.push(p);
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const previous = stroke.points[stroke.points.length - 2];
    ctx.beginPath();
    ctx.moveTo(previous.x, previous.y);
    ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width * (0.65 + p.pressure * 0.7);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }

  function finish(event?: PointerEvent<HTMLCanvasElement>) {
    if (event?.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (activeStroke.current?.points.length) {
      const completed = activeStroke.current;
      setStrokes((previous) => [...previous, completed]);
      activeStroke.current = null;
    }
  }

  function redraw(nextStrokes: Stroke[]) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of nextStrokes) {
      const first = stroke.points[0];
      if (!first) continue;
      ctx.beginPath();
      ctx.arc(first.x, first.y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fillStyle = stroke.color;
      ctx.fill();
      for (let index = 1; index < stroke.points.length; index += 1) {
        const previous = stroke.points[index - 1];
        const current = stroke.points[index];
        ctx.beginPath();
        ctx.moveTo(previous.x, previous.y);
        ctx.lineTo(current.x, current.y);
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width * (0.65 + current.pressure * 0.7);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }
    }
  }

  function undo() {
    const next = strokes.slice(0, -1);
    setStrokes(next);
    setImportedImage(null);
    redraw(next);
    setError("");
    setMessage(next.length ? "Dernier trait annulé." : "La zone de signature est vide.");
  }

  function clear() {
    canvasRef.current?.getContext("2d")?.clearRect(0, 0, 1200, 420);
    setStrokes([]);
    setImportedImage(null);
    setError("");
    setMessage("Zone de signature effacée.");
  }

  function exportSvg() {
    const paths = strokes.map((stroke) => {
      const d = stroke.points.map((p, index) =>
        (index ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1),
      ).join(" ");
      return '<path d="' + d + '" fill="none" stroke="' + stroke.color +
        '" stroke-width="' + stroke.width + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }).join("");
    const image = importedImage
      ? '<image href="' + importedImage + '" width="1200" height="420" preserveAspectRatio="xMidYMid meet"/>'
      : "";
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="420" viewBox="0 0 1200 420">' + image + paths + "</svg>";
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-signature.svg";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > MAX_IMPORT_BYTES) {
      setError("Choisissez une image PNG, JPEG ou WebP de 5 Mo maximum.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result);
      const image = new Image();
      image.onload = () => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = Math.min((canvas.width - 80) / image.width, (canvas.height - 80) / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        setStrokes([]);
        setImportedImage(data);
        setError("");
        setMessage("Image importée dans la zone de signature.");
      };
      image.onerror = () => setError("Cette image ne peut pas être ouverte.");
      image.src = data;
    };
    reader.onerror = () => setError("Impossible de lire ce fichier.");
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  async function loadSavedSignature(asset: (typeof savedSignatures)[number]) {
    if (!asset.url) return;
    setLoadingSignatureId(asset.id);
    setLibraryError("");
    try {
      // Signed URLs are short-lived: renew the URL from the authorized organization library on every use.
      const libraryResponse = await fetch("/api/organizations/" + organizationId + "/document-assets", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const libraryResult = await libraryResponse.json() as {
        error?: string;
        assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }>;
      };
      if (!libraryResponse.ok) throw new Error(libraryResult.error || "Impossible de vérifier la bibliothèque privée.");
      const freshAsset = (libraryResult.assets ?? []).find((item) => item.id === asset.id && item.category === "signature");
      if (!freshAsset?.url) throw new Error("Cette signature n’est plus disponible dans le coffre de l’organisation.");
      setSavedSignatures((libraryResult.assets ?? []).filter((item) =>
        item.category === "signature" && item.mimeType.startsWith("image/") && item.url,
      ));
      const response = await fetch(freshAsset.url, { credentials: "same-origin" });
      if (!response.ok) throw new Error("La signature enregistrée n’est plus accessible.");
      const blob = await response.blob();
      if (blob.size < 1 || blob.size > MAX_SAVED_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(blob.type)) {
        throw new Error("Le fichier de signature enregistré n’a pas un format ou une taille autorisés.");
      }
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture de la signature impossible."));
        reader.onerror = () => reject(new Error("Lecture de la signature impossible."));
        reader.readAsDataURL(blob);
      });
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("La zone de signature est indisponible.");
      context.clearRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min((canvas.width - 80) / image.width, (canvas.height - 80) / image.height);
      const imageWidth = image.width * scale;
      const imageHeight = image.height * scale;
      context.drawImage(image, (canvas.width - imageWidth) / 2, (canvas.height - imageHeight) / 2, imageWidth, imageHeight);
      setStrokes([]);
      setImportedImage(data);
      setSignatureName(asset.name);
      setError("");
      setMessage("Signature « " + asset.name + " » chargée dans l’atelier. Vous pouvez l’exporter ou la réenregistrer.");
    } catch (cause) {
      setLibraryError(cause instanceof Error ? cause.message : "Impossible de charger cette signature.");
    } finally {
      setLoadingSignatureId(null);
    }
  }

  async function exportPng(): Promise<Blob> {
    const canvas = canvasRef.current;
    if (!canvas || (!strokes.length && !importedImage)) throw new Error("Dessinez ou importez une signature avant de continuer.");
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("La création du PNG a échoué.");
    if (blob.size > MAX_SAVED_BYTES) throw new Error("Le fichier dépasse la limite de 8 Mo.");
    return blob;
  }

  async function downloadPng() {
    try {
      const blob = await exportPng();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "pactora-signature.png";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
      setMessage("Signature PNG transparente exportée.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Export PNG impossible.");
    }
  }

  async function saveToLibrary() {
    setSaving(true);
    setError("");
    setMessage("Enregistrement dans la bibliothèque privée…");
    try {
      const blob = await exportPng();
      const form = new FormData();
      form.set("file", new File([blob], "signature.png", { type: "image/png" }));
      form.set("category", "signature");
      form.set("name", signatureName.trim().slice(0, 120) || "Signature personnelle");
      const response = await fetch("/api/organizations/" + organizationId + "/document-assets", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "La bibliothèque a refusé cet enregistrement.");
      setMessage("Signature enregistrée dans la bibliothèque privée de l’organisation. Vous pouvez la retrouver parmi les autres ressources.");
      try {
        const libraryResponse = await fetch("/api/organizations/" + organizationId + "/document-assets", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const libraryResult = await libraryResponse.json() as {
          assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }>;
        };
        if (libraryResponse.ok) setSavedSignatures((libraryResult.assets ?? []).filter((asset) =>
          asset.category === "signature" && asset.mimeType.startsWith("image/") && asset.url,
        ));
        else setLibraryError("Signature enregistrée ; actualisez la page pour voir la nouvelle ressource.");
      } catch {
        setLibraryError("Signature enregistrée ; actualisez la page pour voir la nouvelle ressource.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer cette signature.");
      setMessage("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="signature-studio">
      <div className="signature-panel">
        <div className="signature-panel-head">
          <div>
            <p className="eyebrow">ZONE DE CAPTURE</p>
            <h2>Votre signature</h2>
            <p>Dessinez avec la souris, le doigt ou un stylet sensible à la pression.</p>
          </div>
          <span className="signature-count">{strokes.length + (importedImage ? 1 : 0)} élément(s)</span>
        </div>
        <div className="signature-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={1200}
            height={420}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            aria-label="Zone de dessin de signature"
            style={{ touchAction: "none" }}
          />
        </div>
        <div className="signature-tools">
          <label>Couleur<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
          <label className="signature-width">Épaisseur <input type="range" min="1" max="12" value={width} onChange={(event) => setWidth(Number(event.target.value))} /><b>{width}px</b></label>
          <label className="signature-import">Importer une image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={importImage} /></label>
          <button type="button" className="signature-quiet" onClick={undo} disabled={!strokes.length}>Annuler le dernier trait</button>
          <button type="button" className="signature-quiet" onClick={clear}>Effacer</button>
        </div>
        <section className="signature-saved-library" aria-labelledby="signature-saved-title">
          <div className="signature-saved-head">
            <div><strong id="signature-saved-title">Mes signatures enregistrées</strong><small>Réutilisez une signature du coffre de cette organisation sans la retéléverser.</small></div>
            <span>{savedSignatures.length}</span>
          </div>
          {libraryLoading ? <p className="signature-library-state">Chargement de la bibliothèque…</p> : null}
          {libraryError ? <p className="signature-error" role="alert">{libraryError}</p> : null}
          {!libraryLoading && !libraryError && savedSignatures.length === 0 ? (
            <p className="signature-library-state">Aucune signature enregistrée. Créez-en une ci-dessus puis choisissez « Enregistrer dans le coffre ».</p>
          ) : null}
          {savedSignatures.length > 0 ? (
            <div className="signature-saved-grid">
              {savedSignatures.map((asset) => (
                <article className="signature-saved-card" key={asset.id}>
                  <div className="signature-saved-preview"><img src={asset.url ?? ""} alt={"Aperçu de " + asset.name} loading="lazy" /></div>
                  <div className="signature-saved-meta"><strong title={asset.name}>{asset.name}</strong><small>{new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(new Date(asset.createdAt))}</small></div>
                  <button type="button" className="signature-button signature-primary" aria-label={"Utiliser la signature " + asset.name} onClick={() => void loadSavedSignature(asset)} disabled={loadingSignatureId !== null}>
                    {loadingSignatureId === asset.id ? "Chargement…" : "Utiliser"}
                  </button>
                </article>
              ))}
            </div>
          ) : null}
        </section>
        <label className="signature-library-name">
          Nom à conserver
          <input value={signatureName} maxLength={120} onChange={(event) => setSignatureName(event.target.value)} placeholder="Ex. Signature du directeur" />
        </label>
        {error ? <p className="signature-error" role="alert">{error}</p> : null}
        {message ? <p role="status" aria-live="polite">{message}</p> : null}
        <div className="signature-export">
          <div><strong>Exporter et conserver</strong><small>PNG transparent · SVG vectoriel pour les traits dessinés. L’image importée reste incorporée au SVG.</small></div>
          <div>
            <button type="button" className="signature-button" onClick={downloadPng}>Télécharger PNG ↓</button>
            <button type="button" className="signature-button" onClick={exportSvg}>Télécharger SVG ↓</button>
            <button type="button" className="signature-button signature-primary" onClick={saveToLibrary} disabled={saving || (!strokes.length && !importedImage)}>{saving ? "Enregistrement…" : "Enregistrer dans le coffre"}</button>
          </div>
        </div>
      </div>
      <aside className="signature-aside">
        <p className="eyebrow">BONNES PRATIQUES</p>
        <h3>Une signature nette, prête à intégrer.</h3>
        <ul>
          <li>Utilisez un fond propre et un trait suffisamment épais.</li>
          <li>Exportez en PNG transparent pour superposer la signature à un PDF.</li>
          <li>Enregistrez une copie privée dans la bibliothèque de l’organisation.</li>
        </ul>
        <div className="signature-notice"><strong>À savoir</strong><p>Cet atelier crée une image de signature. Il ne constitue pas, à lui seul, une procédure de signature électronique certifiée, un horodatage probant ou un certificat d’identité. Pour une signature engageante, utilisez Pactora Sign et son parcours de preuve.</p></div>
      </aside>
    </section>
  );
}
