"use client";

import { useCallback, useEffect, useState } from "react";
import type { PactManifest } from "@/lib/pact-package";

type Payload = { document: { id: string; title: string }; version: number; manifest: PactManifest; assets: Record<string, string> };

function assetUrl(manifest: PactManifest, assets: Record<string, string>, path: string) {
  const meta = manifest.assets.find((item) => item.path === path);
  const encoded = assets[path];
  return meta && encoded ? `data:${meta.mediaType};base64,${encoded}` : "";
}

export function PactDocumentEditor({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/${documentId}`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Ouverture impossible.");
      setData(result as Payload);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ouverture impossible."); }
    finally { setLoading(false); }
  }, [organizationId, documentId]);
  useEffect(() => { void load(); }, [load]);

  function updateElement(id: string, patch: Record<string, unknown>) {
    if (!data) return;
    setData({ ...data, manifest: { ...data.manifest, document: {
      ...data.manifest.document,
      elements: data.manifest.document.elements.map((element) => element.id === id ? { ...element, ...patch } : element),
    } } });
    setNotice("Modifications non enregistrées.");
  }

  function addText() {
    if (!data) return;
    const page = data.manifest.document.pages[0];
    const element = {
      id: crypto.randomUUID(), pageId: page.id, kind: "text", x: 42, y: 42, width: 260, height: 48,
      rotation: 0, zIndex: data.manifest.document.elements.length + 1, text: "Nouveau texte",
      fontSize: 18, fontFamily: "Arial", color: "#172033", textAlign: "left",
    };
    setData({ ...data, manifest: { ...data.manifest, document: {
      ...data.manifest.document, elements: [...data.manifest.document.elements, element],
    } } });
    setNotice("Texte ajouté. Modifiez-le puis enregistrez la nouvelle version.");
  }

  function addRectangle() {
    if (!data) return;
    const page = data.manifest.document.pages[0];
    const element = {
      id: crypto.randomUUID(), pageId: page.id, kind: "shape", shape: "rectangle", x: 42, y: 110,
      width: 180, height: 90, rotation: 0, zIndex: data.manifest.document.elements.length + 1,
      fill: "#e8eef8", stroke: "#385987", strokeWidth: 2,
    };
    setData({ ...data, manifest: { ...data.manifest, document: {
      ...data.manifest.document, elements: [...data.manifest.document.elements, element],
    } } });
    setNotice("Forme ajoutée. Enregistrez pour créer une nouvelle version.");
  }

  async function save() {
    if (!data || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/${documentId}`, {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manifest: data.manifest, assets: data.assets }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Enregistrement impossible.");
      setNotice(`Nouvelle version enregistrée : v${result.version} · SHA-256 ${result.checksum.slice(0, 16)}…`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Enregistrement impossible."); }
    finally { setSaving(false); }
  }

  if (loading) return <section className="workspace-section"><p>Ouverture du document PACT natif…</p></section>;
  if (error && !data) return <section className="workspace-section"><p className="auth-error" role="alert">{error}</p><button className="quiet-button" type="button" onClick={() => void load()}>Réessayer</button></section>;
  if (!data) return null;

  return <section className="workspace-section pact-editor">
    <div className="workspace-section-heading"><div><p className="eyebrow">STUDIO NATIF · FORMAT .PACT</p><h2>Éditeur du document</h2><p>Version ouverte : v{data.version} · {data.manifest.document.pages.length} page(s) · {data.manifest.document.elements.length} élément(s)</p></div>
      <div className="workspace-actions"><button type="button" className="quiet-button" onClick={addText}>+ Texte</button><button type="button" className="quiet-button" onClick={addRectangle}>+ Rectangle</button><button type="button" className="primary-button" onClick={save} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer une version"}</button></div>
    </div>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}{notice ? <p className="success-text" role="status">{notice}</p> : null}
    <div className="pact-editor-pages">
      {data.manifest.document.pages.map((page, pageIndex) => {
        const elements = data.manifest.document.elements.filter((element) => element.pageId === page.id).slice().sort((a,b) => Number(a.zIndex)-Number(b.zIndex));
        const scale = Math.min(760 / page.widthPt, 1.25);
        return <article className="pact-editor-page" key={page.id}>
          <header><strong>Page {pageIndex + 1}</strong><span>{page.widthPt} × {page.heightPt} pt</span></header>
          <div style={{ position: "relative", width: page.widthPt * scale, height: page.heightPt * scale, maxWidth: "100%", background: page.background ?? "#fff", boxShadow: "0 8px 30px #18263b18", overflow: "hidden" }}>
            {elements.map((element) => {
              const style = { position: "absolute" as const, left: Number(element.x)*scale, top: Number(element.y)*scale, width: Number(element.width)*scale, height: Number(element.height)*scale, transform: `rotate(${Number(element.rotation ?? 0)}deg)`, zIndex: Number(element.zIndex), boxSizing: "border-box" as const };
              if (element.kind === "text") return <textarea key={element.id} aria-label="Texte du document" value={String(element.text ?? "")} onChange={(event) => updateElement(String(element.id), { text: event.target.value })} style={{ ...style, resize: "both", border: "1px dashed #9aabc3", background: "transparent", color: String(element.color ?? "#172033"), fontFamily: String(element.fontFamily ?? "Arial"), fontSize: Number(element.fontSize ?? 14)*scale, textAlign: (element.textAlign as "left"|"center"|"right") ?? "left", padding: 3 }} />;
              if (element.kind === "image" || element.kind === "stamp") {
                const src = assetUrl(data.manifest, data.assets, String(element.assetPath));
                return src ? <img key={element.id} alt={element.kind === "stamp" ? "Cachet" : "Image du document"} src={src} style={{ ...style, objectFit: "contain" }} /> : null;
              }
              if (element.kind === "shape") return <div key={element.id} style={{ ...style, border: `${Number(element.strokeWidth ?? 1)}px solid ${String(element.stroke ?? "#385987")}`, background: String(element.fill ?? "transparent"), borderRadius: element.shape === "ellipse" ? "50%" : 0 }} />;
              if (element.kind === "table" && Array.isArray(element.rows)) return <div key={element.id} style={{ ...style, overflow: "hidden", fontSize: 10*scale }}>{(element.rows as unknown[][]).map((row, index) => <div key={index} style={{ display: "flex", borderBottom: "1px solid #ccd4df" }}>{row.map((cell, cellIndex) => <span key={cellIndex} style={{ flex: 1, padding: 3 }}>{String(cell ?? "")}</span>)}</div>)}</div>;
              return null;
            })}
          </div>
        </article>;
      })}
    </div>
    <p className="muted">Les enregistrements créent une version immuable. Les versions précédentes restent disponibles dans l’historique du coffre.</p>
  </section>;
}
