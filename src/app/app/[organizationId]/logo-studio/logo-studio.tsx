"use client";

import { useMemo, useState } from "react";

const palettes = [
  { name: "PACTORA", colors: ["#111B38", "#4722D9", "#174FDC"] },
  { name: "Émeraude", colors: ["#123B35", "#20A486", "#D5F2E3"] },
  { name: "Minéral", colors: ["#242A35", "#6B7280", "#E7E8EC"] },
  { name: "Terre", colors: ["#442C25", "#C16B45", "#E9C9A6"] },
];
const marks = ["monogram", "orbit", "spark", "frame"] as const;

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character] || character);
}

export function LogoStudio({ initialName = "PACTORA" }: { initialName?: string }) {
  const [name, setName] = useState(initialName);
  const [tagline, setTagline] = useState("L’activité, en toute maîtrise.");
  const [mark, setMark] = useState<(typeof marks)[number]>("orbit");
  const [palette, setPalette] = useState(0);
  const [font, setFont] = useState("Manrope");
  const [shape, setShape] = useState("rounded");
  const colors = palettes[palette].colors;
  const initials = (name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("") || "P").toUpperCase();
  const svg = useMemo(() => {
    const [dark, accent, light] = colors;
    const outer = shape === "circle" ? '<circle cx="80" cy="80" r="68" fill="' + dark + '"/>' : shape === "square" ? '<rect x="12" y="12" width="136" height="136" fill="' + dark + '"/>' : '<rect x="12" y="12" width="136" height="136" rx="38" fill="' + dark + '"/>';
    const glyph = mark === "monogram" ? '<text x="80" y="101" text-anchor="middle" font-size="62" font-weight="800" fill="' + light + '">' + escapeXml(initials) + '</text>' : mark === "orbit" ? '<circle cx="80" cy="80" r="39" fill="none" stroke="' + light + '" stroke-width="8"/><ellipse cx="80" cy="80" rx="58" ry="22" transform="rotate(-34 80 80)" fill="none" stroke="' + accent + '" stroke-width="9"/><circle cx="119" cy="47" r="8" fill="' + light + '"/>' : mark === "spark" ? '<path d="M80 24 94 65 136 80 94 95 80 136 66 95 24 80 66 65Z" fill="' + light + '"/><circle cx="119" cy="43" r="8" fill="' + accent + '"/>' : '<path d="M43 48h74v64H43z" fill="none" stroke="' + light + '" stroke-width="9"/><path d="M57 94 77 74l15 14 19-25" fill="none" stroke="' + accent + '" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300"><rect width="900" height="300" rx="28" fill="#fff"/><g transform="translate(42 70)">' + outer + glyph + '</g><text x="225" y="157" font-family="' + font + ',Arial,sans-serif" font-size="68" font-weight="800" letter-spacing="-2" fill="' + dark + '">' + escapeXml(name || "Votre marque") + '</text><text x="229" y="205" font-family="' + font + ',Arial,sans-serif" font-size="24" fill="' + accent + '">' + escapeXml(tagline) + '</text></svg>';
  }, [colors, font, initials, mark, name, shape, tagline]);

  function downloadSvg() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "pactora-logo.svg"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function downloadPng() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = 1800; canvas.height = 600;
      const context = canvas.getContext("2d"); if (!context) return;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (png) { const pngUrl = URL.createObjectURL(png); const anchor = document.createElement("a"); anchor.href = pngUrl; anchor.download = "pactora-logo.png"; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000); }
    } finally { URL.revokeObjectURL(url); }
  }

  return <section className="workspace-section grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(360px,.95fr)]">
    <div className="file-card space-y-4 p-5">
      <div><h2 className="font-semibold">Identité de marque</h2><p className="mt-1 text-sm text-[var(--muted)]">Composez un symbole, une signature typographique et une palette exportable.</p></div>
      <label className="block text-sm">Nom de la marque<input className="mt-1 w-full" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-sm">Signature<input className="mt-1 w-full" maxLength={80} value={tagline} onChange={(e) => setTagline(e.target.value)} /></label>
      <div><p className="mb-2 text-sm font-medium">Symbole</p><div className="grid grid-cols-4 gap-2">{marks.map((item) => <button key={item} type="button" onClick={() => setMark(item)} className={mark === item ? "button-primary" : "quiet-button"}>{item === "monogram" ? "Initiales" : item === "orbit" ? "Orbite" : item === "spark" ? "Éclat" : "Cadre"}</button>)}</div></div>
      <label className="block text-sm">Silhouette du symbole<select className="mt-1 w-full" value={shape} onChange={(e) => setShape(e.target.value)}><option value="rounded">Carré arrondi</option><option value="circle">Cercle</option><option value="square">Carré</option></select></label>
      <label className="block text-sm">Typographie<select className="mt-1 w-full" value={font} onChange={(e) => setFont(e.target.value)}><option>Manrope</option><option>Arial</option><option>Georgia</option><option>Trebuchet MS</option></select></label>
      <div><p className="mb-2 text-sm font-medium">Palettes</p><div className="grid grid-cols-2 gap-2">{palettes.map((item, index) => <button key={item.name} type="button" onClick={() => setPalette(index)} className={palette === index ? "rounded-xl border-2 border-[var(--accent)] p-3 text-left" : "rounded-xl border border-[var(--line)] p-3 text-left"}><span className="flex gap-1">{item.colors.map((color) => <i key={color} className="h-5 flex-1 rounded" style={{ backgroundColor: color }} />)}</span><span className="mt-2 block text-xs">{item.name}</span></button>)}</div></div>
      <div className="flex flex-wrap gap-2"><button className="button-primary" type="button" onClick={downloadSvg}>Exporter SVG</button><button className="quiet-button" type="button" onClick={downloadPng}>Exporter PNG HD</button></div>
    </div>
    <div className="file-card flex min-h-[420px] flex-col items-center justify-center gap-4 p-5"><p className="eyebrow">APERÇU EN DIRECT</p><div className="w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-white" dangerouslySetInnerHTML={{ __html: svg }} /><p className="text-xs text-[var(--muted)]">Le SVG est vectoriel et reste net à toutes les tailles. Les polices sont référencées par nom et peuvent être substituées selon l’appareil.</p></div>
  </section>;
}
