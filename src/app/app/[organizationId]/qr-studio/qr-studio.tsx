"use client";

import QRCode from "qrcode";
import { useState } from "react";

type CorrectionLevel = "L" | "M" | "Q" | "H";

const MAX_QR_BYTES = 2_953;

export function QrStudio() {
  const [value, setValue] = useState("");
  const [correction, setCorrection] = useState<CorrectionLevel>("M");
  const [foreground, setForeground] = useState("#14213d");
  const [background, setBackground] = useState("#ffffff");
  const [dataUrl, setDataUrl] = useState("");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate() {
    const content = value.trim();
    if (!content) {
      setError("Saisissez un texte, une URL ou une information à partager.");
      setDataUrl("");
      setSvg("");
      return;
    }
    const byteLength = new TextEncoder().encode(content).length;
    if (byteLength > MAX_QR_BYTES) {
      setError("Le contenu dépasse la capacité maximale prise en charge par cet atelier (2 953 octets en correction faible).");
      setDataUrl("");
      setSvg("");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const options = {
        errorCorrectionLevel: correction,
        margin: 4,
        width: 960,
        color: { dark: foreground, light: background },
      } as const;
      const [png, vector] = await Promise.all([
        QRCode.toDataURL(content, options),
        QRCode.toString(content, { ...options, type: "svg" }),
      ]);
      setDataUrl(png);
      setSvg(vector);
    } catch {
      setDataUrl("");
      setSvg("");
      setError("Impossible d’encoder ce contenu. Réduisez sa longueur ou essayez un autre niveau de correction.");
    } finally {
      setBusy(false);
    }
  }

  function downloadPng() {
    if (!dataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = dataUrl;
    anchor.download = "pactora-qr-code.png";
    anchor.click();
  }

  function downloadSvg() {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-qr-code.svg";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="workspace-section space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,.8fr)]">
        <div className="file-card space-y-4 p-5">
          <div>
            <h2 className="font-semibold">Contenu du QR Code</h2>
            <p className="mt-1 text-sm">Lien de site, texte, coordonnées, référence ou toute information à partager.</p>
          </div>
          <label className="block text-sm font-medium" htmlFor="qr-content">Contenu à encoder</label>
          <textarea id="qr-content" className="min-h-36 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm" maxLength={12000} placeholder="https://exemple.com ou votre texte…" value={value} onChange={(event) => setValue(event.target.value)} />
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Correction d’erreur
              <select className="mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2" value={correction} onChange={(event) => setCorrection(event.target.value as CorrectionLevel)}>
                <option value="L">L · 7 %</option><option value="M">M · 15 %</option><option value="Q">Q · 25 %</option><option value="H">H · 30 %</option>
              </select>
            </label>
            <label className="text-sm">Couleur du code
              <input className="mt-1 h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1" type="color" value={foreground} onChange={(event) => setForeground(event.target.value)} />
            </label>
            <label className="text-sm">Fond
              <input className="mt-1 h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1" type="color" value={background} onChange={(event) => setBackground(event.target.value)} />
            </label>
          </div>
          <button className="button-primary" type="button" disabled={busy} onClick={generate}>{busy ? "Génération…" : "Générer le QR Code"}</button>
          {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
          <p className="text-xs text-[var(--muted)]">Le QR Code est généré dans votre navigateur. Le contenu saisi n’est pas envoyé au serveur PACTORA.</p>
        </div>
        <div className="file-card flex min-h-[360px] flex-col items-center justify-center gap-4 p-5 text-center">
          <div className="flex min-h-[260px] w-full items-center justify-center rounded-2xl bg-white p-4">
            {dataUrl ? <img src={dataUrl} alt="QR Code généré" className="h-auto max-h-[260px] w-auto max-w-full" /> : <div className="max-w-[220px] text-sm text-slate-500">Votre QR Code apparaîtra ici après génération.</div>}
          </div>
          {dataUrl ? <div className="flex flex-wrap justify-center gap-2"><button className="button-primary" type="button" onClick={downloadPng}>Télécharger PNG</button><button className="quiet-button" type="button" onClick={downloadSvg}>Télécharger SVG</button></div> : null}
        </div>
      </div>
    </section>
  );
}
