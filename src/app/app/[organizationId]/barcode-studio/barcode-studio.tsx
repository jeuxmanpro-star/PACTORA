"use client";

import JsBarcode from "jsbarcode";
import { useEffect, useRef, useState } from "react";
import { Code39InputError, renderCode39Svg } from "@/lib/code39";

type Format = "CODE39" | "CODE128" | "EAN13";

export function BarcodeStudio() {
  const [value, setValue] = useState("PACTORA-2026");
  const [format, setFormat] = useState<Format>("CODE128");
  const [showText, setShowText] = useState(true);
  const [height, setHeight] = useState(112);
  const [error, setError] = useState("");
  const [scanResult, setScanResult] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    try {
      if (format === "CODE39") {
        node.innerHTML = renderCode39Svg(value, { showText, height });
      } else {
        node.innerHTML = "";
        JsBarcode(node, value.trim(), {
          format, displayValue: showText, height, width: 2, margin: 18,
          background: "#ffffff", lineColor: "#111827", font: "Arial",
          valid: (valid: boolean) => { if (!valid) setError("Valeur invalide pour ce format."); },
        });
      }
      setError("");
    } catch (cause) {
      node.innerHTML = "";
      setError(cause instanceof Code39InputError ? cause.message : format === "EAN13"
        ? "EAN-13 attend 12 chiffres (contrôle calculé) ou 13 chiffres (contrôle vérifié)."
        : "Valeur invalide pour ce code-barres.");
    }
  }, [value, format, showText, height]);

  function printBarcode() {
    const node = svgRef.current;
    if (!node || error || !node.innerHTML) return;
    const printWindow = window.open("", "_blank", "width=720,height=520");
    if (!printWindow) {
      setError("Autorisez les fenêtres contextuelles pour lancer l’impression.");
      return;
    }
    printWindow.opener = null;
    const document = printWindow.document;
    document.title = `PACTORA — ${format}`;
    const style = document.createElement("style");
    style.textContent = "@page{margin:12mm}body{font-family:Arial,sans-serif;margin:0;padding:24px;text-align:center;color:#111}h1{font-size:16px;font-weight:600;margin:0 0 24px}svg{display:block;max-width:100%;height:auto;margin:0 auto}";
    const heading = document.createElement("h1");
    heading.textContent = `Code-barres ${format}`;
    const graphic = node.cloneNode(true) as SVGSVGElement;
    graphic.setAttribute("width", "100%");
    document.head.appendChild(style);
    document.body.append(heading, graphic);
    printWindow.focus();
    printWindow.onafterprint = () => printWindow.close();
    printWindow.print();
  }

  function download() {
    const node = svgRef.current;
    if (!node || error || !node.innerHTML) return;
    const markup = node.innerHTML.startsWith("<svg") ? node.innerHTML : new XMLSerializer().serializeToString(node);
    const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `pactora-${format.toLowerCase()}.svg`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function scanFile(file: File) {
    setScanBusy(true); setScanResult(""); setError("");
    try {
      // ZXing is only needed by the image-scanning action. Keep its decoder
      // and image-processing dependencies out of the initial generator chunk.
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      const reader = new BrowserMultiFormatReader();
      const url = URL.createObjectURL(file);
      try {
        const result = await reader.decodeFromImageUrl(url);
        setScanResult(result.getText());
      } finally { URL.revokeObjectURL(url); }
    } catch {
      setError("Aucun code lisible détecté. Essayez une image plus nette, bien éclairée et cadrée.");
    } finally { setScanBusy(false); }
  }

  return <section className="workspace-section grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.8fr)]">
    <div className="file-card space-y-4 p-5">
      <div><h2 className="font-semibold">Générateur de codes-barres</h2><p className="mt-1 text-sm">Code 39, Code 128 et EAN-13. Export vectoriel et lecture d’images.</p></div>
      <label className="block text-sm">Format<select className="mt-1 w-full" value={format} onChange={(e) => { setFormat(e.target.value as Format); setValue(e.target.value === "EAN13" ? "123456789012" : "PACTORA-2026"); }}><option value="CODE128">Code 128 · alphanumérique</option><option value="EAN13">EAN-13 · produit</option><option value="CODE39">Code 39 · classique</option></select></label>
      <label className="block text-sm">Valeur à encoder<input className="mt-1 w-full" maxLength={format === "EAN13" ? 13 : 80} value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showText} onChange={(e) => setShowText(e.target.checked)} /> Afficher la valeur lisible</label>
      <label className="block text-sm">Hauteur : {height} px<input className="mt-2 w-full" type="range" min="48" max="240" step="8" value={height} onChange={(e) => setHeight(Number(e.target.value))} /></label>
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <div className="flex flex-wrap gap-2"><button className="button-primary" type="button" disabled={Boolean(error)} onClick={download}>Exporter le code en SVG</button><button className="quiet-button" type="button" disabled={Boolean(error)} onClick={printBarcode}>Imprimer</button></div>
      <div className="border-t border-[var(--line)] pt-4"><h3 className="font-semibold">Lire un code depuis une image</h3><label className="quiet-button mt-2 inline-flex cursor-pointer">{scanBusy ? "Lecture…" : "Importer une photo"}<input className="sr-only" type="file" accept="image/*" disabled={scanBusy} onChange={(e) => { const file = e.target.files?.[0]; e.currentTarget.value = ""; if (file) void scanFile(file); }} /></label>
        {scanResult ? <div className="mt-3 rounded-xl bg-[var(--surface-raised)] p-3 text-sm"><p className="text-xs text-[var(--muted)]">Résultat détecté</p><p className="break-all font-mono">{scanResult}</p><button className="quiet-button mt-2" type="button" onClick={() => { setValue(scanResult); setScanResult(""); }}>Utiliser cette valeur</button></div> : null}
      </div>
      <p className="text-xs text-[var(--muted)]">La lecture d’image utilise ZXing dans le navigateur. Les données de l’image ne sont pas envoyées à PACTORA.</p>
    </div>
    <div className="file-card flex min-h-[320px] items-center justify-center overflow-x-auto bg-white p-5"><svg ref={svgRef} role="img" aria-label={`Code-barres ${format}`} /></div>
  </section>;
}
