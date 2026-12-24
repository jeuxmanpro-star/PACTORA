"use client";

import { useMemo, useState } from "react";
import { Code39InputError, renderCode39Svg } from "@/lib/code39";

export function BarcodeStudio() {
  const [value, setValue] = useState("PACTORA-2026");
  const [checksum, setChecksum] = useState(false);
  const [showText, setShowText] = useState(true);
  const [height, setHeight] = useState(112);
  const [error, setError] = useState("");

  const svg = useMemo(() => {
    try {
      setError("");
      return renderCode39Svg(value, { includeChecksum: checksum, showText, height });
    } catch (cause) {
      if (cause instanceof Code39InputError) setError(cause.message);
      else setError("Impossible de générer ce code-barres.");
      return "";
    }
  }, [value, checksum, showText, height]);

  function download() {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-code39.svg";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="workspace-section grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.8fr)]">
      <div className="file-card space-y-4 p-5">
        <div><h2 className="font-semibold">Paramètres du code-barres</h2><p className="mt-1 text-sm">Génération Code 39 avec caractère de contrôle facultatif.</p></div>
        <label className="block text-sm font-medium" htmlFor="code39-value">Valeur à encoder</label>
        <input id="code39-value" className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3" maxLength={80} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Ex. PACTORA-2026" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checksum} onChange={(event) => setChecksum(event.target.checked)} /> Ajouter le contrôle Mod-43</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showText} onChange={(event) => setShowText(event.target.checked)} /> Afficher la valeur sous le code</label>
        <label className="block text-sm">Hauteur des barres : {height} px<input className="mt-2 w-full" type="range" min="48" max="240" step="8" value={height} onChange={(event) => setHeight(Number(event.target.value))} /></label>
        {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : <p className="text-xs text-[var(--muted)]">Lettres A–Z, chiffres, espace et caractères Code 39 standard. Les minuscules sont converties en majuscules.</p>}
      </div>
      <div className="file-card flex min-h-[300px] flex-col items-center justify-center gap-4 p-5">
        {svg ? <div className="w-full overflow-x-auto rounded-xl bg-white p-4" dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="text-sm text-[var(--muted)]">Corrigez la valeur pour afficher le code-barres.</p>}
        <button className="button-primary" type="button" disabled={!svg} onClick={download}>Télécharger en SVG</button>
      </div>
    </section>
  );
}
