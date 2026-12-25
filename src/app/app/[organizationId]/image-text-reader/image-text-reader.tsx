"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";

type TextBox = {
  id: number;
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

const MAX_IMAGE_BYTES = 18 * 1024 * 1024;
const SUPPORTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function ImageTextReader() {
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [language, setLanguage] = useState("fra");
  const [boxes, setBoxes] = useState<TextBox[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Importez une image contenant du texte pour commencer.");
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const output = useMemo(
    () => boxes.filter((box) => selected.includes(box.id)).map((box) => box.text).join("\n"),
    [boxes, selected],
  );

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!nextFile) return;
    if (!SUPPORTED_TYPES.has(nextFile.type)) {
      setError("Format non pris en charge. Utilisez PNG, JPEG ou WebP.");
      return;
    }
    if (nextFile.size > MAX_IMAGE_BYTES) {
      setError("L’image dépasse la limite de 18 Mo.");
      return;
    }

    const nextUrl = URL.createObjectURL(nextFile);
    setFile(nextFile);
    setImageUrl(nextUrl);
    setBoxes([]);
    setSelected([]);
    setImageSize({ width: 0, height: 0 });
    setError("");
    setMessage("Image chargée. Choisissez la langue puis lancez la lecture.");
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth * image.naturalHeight > 18_000_000) {
        setFile(null);
        setImageUrl(null);
        setError("Image trop grande pour une lecture fluide. Réduisez-la à 18 mégapixels maximum.");
        return;
      }
      setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => setError("Impossible de lire cette image.");
    image.src = nextUrl;
  }

  async function recognize() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setMessage("Chargement du moteur OCR et de son modèle linguistique…");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(language);
      try {
        setMessage("Lecture en cours dans votre navigateur. Les pixels de l’image ne sont pas envoyés à PACTORA.");
        const result = await worker.recognize(file, {}, { blocks: true, text: true });
        const lines = (result.data.blocks ?? []).flatMap((block) =>
          block.paragraphs.flatMap((paragraph) => paragraph.lines),
        )
          .map((line, index) => ({
            id: index,
            text: line.text.trim(),
            confidence: Math.round(line.confidence),
            x0: line.bbox.x0,
            y0: line.bbox.y0,
            x1: line.bbox.x1,
            y1: line.bbox.y1,
          }))
          .filter((line) => line.text.length > 0);
        setBoxes(lines);
        setSelected(lines.map((line) => line.id));
        setMessage(lines.length
          ? `${lines.length} ligne(s) détectée(s). Touchez un cadre pour inclure ou exclure sa ligne du texte final.`
          : "Aucun texte détecté. Essayez une image plus nette ou une autre langue.");
      } finally {
        await worker.terminate();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La reconnaissance a échoué. Réessayez avec une image plus nette.");
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  function toggleBox(id: number) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function selectAll() {
    setSelected(boxes.map((box) => box.id));
  }

  async function copyText() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setMessage("Texte copié dans le presse-papiers.");
    } catch {
      setError("La copie automatique est indisponible. Sélectionnez le texte pour le copier manuellement.");
    }
  }

  function downloadText() {
    if (!output) return;
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-texte-extrait.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-section" style={{ display: "grid", gap: 16 }}>
      <div className="file-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 14, padding: 18 }}>
        <label style={{ display: "grid", gap: 7, flex: "1 1 240px", fontSize: 12, fontWeight: 700 }}>
          Image à analyser
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} />
        </label>
        <label style={{ display: "grid", gap: 7, minWidth: 170, fontSize: 12, fontWeight: 700 }}>
          Langue du document
          <select value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="fra">Français</option>
            <option value="eng">Anglais</option>
            <option value="fra+eng">Français + anglais</option>
          </select>
        </label>
        <button className="button-primary" type="button" disabled={!file || !imageSize.width || busy} onClick={recognize}>
          {busy ? "Lecture en cours…" : "Lire le texte"}
        </button>
      </div>

      {error ? <p role="alert" style={{ color: "var(--danger, #b42318)", fontSize: 13 }}>{error}</p> : null}
      <p role="status" aria-live="polite" style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>{message}</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 16, alignItems: "start" }}>
        <section className="file-card" style={{ minWidth: 0, padding: 14, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
            <strong style={{ fontSize: 13 }}>Image et zones détectées</strong>
            {imageSize.width ? <span style={{ color: "var(--muted)", fontSize: 10 }}>{imageSize.width} × {imageSize.height} px</span> : null}
          </div>
          {imageUrl ? (
            <div style={{ display: "inline-block", position: "relative", maxWidth: "100%", justifySelf: "center", lineHeight: 0 }}>
              <img src={imageUrl} alt="Image importée pour la reconnaissance de texte" style={{ display: "block", maxWidth: "100%", maxHeight: "70vh", width: "auto", height: "auto", objectFit: "contain" }} />
              {boxes.map((box) => (
                <button
                  key={box.id}
                  type="button"
                  aria-label={`Ligne ${box.id + 1} : ${box.text}`}
                  aria-pressed={selected.includes(box.id)}
                  onClick={() => toggleBox(box.id)}
                  title={`Ligne ${box.id + 1} · confiance ${box.confidence}% · ${box.text}`}
                  style={{
                    position: "absolute",
                    left: `${(box.x0 / imageSize.width) * 100}%`,
                    top: `${(box.y0 / imageSize.height) * 100}%`,
                    width: `${((box.x1 - box.x0) / imageSize.width) * 100}%`,
                    height: `${((box.y1 - box.y0) / imageSize.height) * 100}%`,
                    padding: 0,
                    border: selected.includes(box.id) ? "2px solid #b7791f" : "1px dashed #667085",
                    background: selected.includes(box.id) ? "rgba(245, 158, 11, .18)" : "rgba(102, 112, 133, .08)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
          ) : (
            <div style={{ minHeight: 260, display: "grid", placeItems: "center", border: "1px dashed var(--line)", borderRadius: 14, color: "var(--muted)", fontSize: 12, textAlign: "center", padding: 20 }}>
              Choisissez une image pour afficher l’aperçu et les cadres de lecture.
            </div>
          )}
          <span style={{ color: "var(--muted)", fontSize: 10 }}>Les cadres sont interactifs : sélectionnez uniquement les lignes à conserver.</span>
        </section>

        <section className="file-card" style={{ minWidth: 0, padding: 14, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
            <strong style={{ fontSize: 13 }}>Texte extrait</strong>
            <span style={{ color: "var(--muted)", fontSize: 10 }}>{selected.length} / {boxes.length} lignes</span>
          </div>
          <textarea
            value={output}
            onChange={(event) => {
              const next = event.target.value.split("\n");
              let cursor = 0;
              setBoxes((current) => current.map((box) => {
                if (!selected.includes(box.id)) return box;
                const text = next[cursor++] ?? "";
                return { ...box, text };
              }));
            }}
            rows={15}
            placeholder="Le texte reconnu apparaîtra ici. Vous pourrez le corriger avant de l’exporter."
            style={{ width: "100%", minHeight: 300, resize: "vertical", padding: 12, border: "1px solid var(--line)", borderRadius: 12, background: "var(--surface)", color: "var(--text)", font: "inherit", fontSize: 13, lineHeight: 1.6 }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className="quiet-button" onClick={selectAll} disabled={!boxes.length}>Tout sélectionner</button>
            <button type="button" className="quiet-button" onClick={copyText} disabled={!output}>Copier</button>
            <button type="button" className="button-primary" onClick={downloadText} disabled={!output}>Exporter en .txt</button>
          </div>
        </section>
      </div>

      <p className="team-governance-note" style={{ margin: 0 }}>
        Traitement local : la reconnaissance s’exécute dans votre navigateur avec Tesseract.js. Le premier lancement télécharge le modèle de langue, qui peut ensuite être conservé dans le cache du navigateur. Aucune image n’est envoyée à un service externe par cet atelier.
      </p>
    </section>
  );
}
