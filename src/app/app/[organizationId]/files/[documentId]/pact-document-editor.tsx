"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { PactManifest } from "@/lib/pact-package";

type Payload = { document: { id: string; title: string }; version: number; manifest: PactManifest; assets: Record<string, string> };
type ElementData = Record<string, unknown> & { id: string; pageId: string; kind: string; x: number; y: number; width: number; height: number };
type DragState = { id: string; mode: "move" | "resize"; pointerX: number; pointerY: number; x: number; y: number; width: number; height: number; scale: number };

function assetUrl(manifest: PactManifest, assets: Record<string, string>, path: string) {
  const meta = manifest.assets.find((item) => item.path === path);
  const encoded = assets[path];
  return meta && encoded ? `data:${meta.mediaType};base64,${encoded}` : "";
}
function clamp(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)); }

export function PactDocumentEditor({ organizationId, documentId }: { organizationId: string; documentId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<DragState | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/${documentId}`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Ouverture impossible.");
      setData(result as Payload); setSelectedId(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ouverture impossible."); }
    finally { setLoading(false); }
  }, [organizationId, documentId]);
  useEffect(() => { void load(); }, [load]);

  const elements = data?.manifest.document.elements as ElementData[] | undefined;
  const selected = elements?.find((element) => element.id === selectedId) ?? null;
  function updateElement(id: string, patch: Record<string, unknown>) {
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: {
      ...previous.manifest.document,
      elements: previous.manifest.document.elements.map((element) => element.id === id ? { ...element, ...patch } : element),
    } } }) : previous);
    setNotice("Modifications non enregistrées.");
  }
  function addElement(element: Record<string, unknown> & { id: string }) {
    if (!data) return;
    const page = data.manifest.document.pages[0];
    if (!page) return;
    const complete = { pageId: page.id, x: 42, y: 42, width: 220, height: 60, rotation: 0, zIndex: data.manifest.document.elements.length + 1, ...element };
    setData({ ...data, manifest: { ...data.manifest, document: { ...data.manifest.document, elements: [...data.manifest.document.elements, complete] } } });
    setSelectedId(element.id); setNotice("Élément ajouté. Enregistrez pour créer une nouvelle version.");
  }
  function addText() {
    addElement({ id: crypto.randomUUID(), kind: "text", text: "Nouveau texte", fontSize: 18, fontFamily: "Arial", color: "#172033", textAlign: "left" });
  }
  function addRectangle() {
    addElement({ id: crypto.randomUUID(), kind: "shape", shape: "rectangle", width: 180, height: 90, fill: "#e8eef8", stroke: "#385987", strokeWidth: 2 });
  }
  async function addImage(file?: File) {
    if (!file) return;
    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError("Choisissez une image PNG, JPEG ou WebP de 10 Mio maximum."); return;
    }
    try {
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Lecture de l’image impossible."));
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.readAsDataURL(file);
      });
      if (!encoded) throw new Error("Image vide.");
      const id = crypto.randomUUID();
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const assetPath = `assets/${id}.${extension}`;
      setData((previous) => previous ? ({ ...previous, assets: { ...previous.assets, [assetPath]: encoded }, manifest: { ...previous.manifest, document: {
        ...previous.manifest.document,
        elements: [...previous.manifest.document.elements, { id, pageId: previous.manifest.document.pages[0]?.id, kind: "image", assetPath, x: 48, y: 48, width: 220, height: 150, rotation: 0, zIndex: previous.manifest.document.elements.length + 1 }],
      } } }) : previous);
      setSelectedId(id); setNotice("Image insérée. Enregistrez pour conserver la modification.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Insertion impossible."); }
    if (fileInput.current) fileInput.current.value = "";
  }
  function duplicateSelected() {
    if (!selected) return;
    const copy = { ...selected, id: crypto.randomUUID(), x: selected.x + 16, y: selected.y + 16, zIndex: (Number(selected.zIndex) || 0) + 1 };
    addElement(copy);
  }
  function deleteSelected() {
    if (!data || !selected) return;
    const removedPath = typeof selected.assetPath === "string" ? selected.assetPath : null;
    const remaining = data.manifest.document.elements.filter((element) => element.id !== selected.id);
    const usedPaths = new Set(remaining.filter((element) => element.kind === "image" || element.kind === "stamp").map((element) => String(element.assetPath)));
    const assets = { ...data.assets };
    if (removedPath && !usedPaths.has(removedPath)) delete assets[removedPath];
    setData({ ...data, assets, manifest: { ...data.manifest, document: { ...data.manifest.document, elements: remaining } } });
    setSelectedId(null); setNotice("Élément supprimé. Enregistrez pour conserver la modification.");
  }
  function startDrag(event: ReactPointerEvent<HTMLElement>, element: ElementData, scale: number, mode: "move" | "resize") {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); setSelectedId(element.id);
    drag.current = { id: element.id, mode, pointerX: event.clientX, pointerY: event.clientY, x: element.x, y: element.y, width: element.width, height: element.height, scale };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePointer(event: ReactPointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = (event.clientX - state.pointerX) / state.scale;
    const dy = (event.clientY - state.pointerY) / state.scale;
    if (state.mode === "move") updateElement(state.id, { x: Math.max(0, state.x + dx), y: Math.max(0, state.y + dy) });
    else updateElement(state.id, { width: Math.max(12, state.width + dx), height: Math.max(12, state.height + dy) });
  }
  function endPointer() { drag.current = null; }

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
      setNotice(`Nouvelle version enregistrée : v${result.version} · SHA-256 ${String(result.checksum).slice(0, 16)}…`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Enregistrement impossible."); }
    finally { setSaving(false); }
  }

  if (loading) return <section className="workspace-section"><p>Ouverture du document PACT natif…</p></section>;
  if (error && !data) return <section className="workspace-section"><p className="auth-error" role="alert">{error}</p><button className="quiet-button" type="button" onClick={() => void load()}>Réessayer</button></section>;
  if (!data) return null;

  return <section className="workspace-section pact-editor">
    <div className="workspace-section-heading">
      <div><p className="eyebrow">STUDIO NATIF · FORMAT .PACT</p><h2>Éditeur du document</h2><p>Version v{data.version} · {data.manifest.document.pages.length} page(s) · {data.manifest.document.elements.length} élément(s)</p></div>
      <div className="workspace-actions">
        <button type="button" className="quiet-button" onClick={addText}>+ Texte</button>
        <button type="button" className="quiet-button" onClick={addRectangle}>+ Forme</button>
        <button type="button" className="quiet-button" onClick={() => fileInput.current?.click()}>+ Image</button>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void addImage(event.target.files?.[0])} />
        <button type="button" className="primary-button" onClick={save} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer une version"}</button>
      </div>
    </div>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}{notice ? <p className="success-text" role="status">{notice}</p> : null}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 18, alignItems: "start" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <span className="muted">Zoom</span><button className="quiet-button" type="button" onClick={() => setZoom((v) => clamp(v - .1, .5, 1.5))}>−</button><strong>{Math.round(zoom * 100)} %</strong><button className="quiet-button" type="button" onClick={() => setZoom((v) => clamp(v + .1, .5, 1.5))}>+</button><button className="quiet-button" type="button" onClick={() => setZoom(1)}>Réinitialiser</button>
        </div>
        <div className="pact-editor-pages">
          {data.manifest.document.pages.map((page, pageIndex) => {
            const scale = Math.min(760 / page.widthPt, 1.25) * zoom;
            const pageElements = (elements ?? []).filter((element) => element.pageId === page.id).slice().sort((a,b) => Number(a.zIndex)-Number(b.zIndex));
            return <article className="pact-editor-page" key={page.id}>
              <header><strong>Page {pageIndex + 1}</strong><span>{page.widthPt} × {page.heightPt} pt</span></header>
              <div onPointerMove={movePointer} onPointerUp={endPointer} onPointerCancel={endPointer} onClick={() => setSelectedId(null)}
                style={{ position: "relative", width: page.widthPt * scale, height: page.heightPt * scale, maxWidth: "100%", background: page.background ?? "#fff", boxShadow: "0 8px 30px #18263b18", overflow: "hidden", touchAction: "none" }}>
                {pageElements.map((element) => {
                  const style: CSSProperties = { position: "absolute", left: element.x*scale, top: element.y*scale, width: element.width*scale, height: element.height*scale, transform: `rotate(${Number(element.rotation ?? 0)}deg)`, zIndex: Number(element.zIndex), boxSizing: "border-box", cursor: "move", outline: selectedId === element.id ? "2px solid #4269e1" : "1px dashed #aab6c8", outlineOffset: 1 };
                  const common = { key: element.id, onPointerDown: (event: ReactPointerEvent<HTMLElement>) => startDrag(event, element, scale, "move"), onClick: (event: ReactMouseEvent) => { event.stopPropagation(); setSelectedId(element.id); } };
                  if (element.kind === "text") return <textarea {...common} onPointerDown={(event) => { if (event.altKey) startDrag(event, element, scale, "move"); else setSelectedId(element.id); }} aria-label="Texte du document" value={String(element.text ?? "")} onChange={(event) => updateElement(element.id, { text: event.target.value })} style={{ ...style, resize: "none", border: 0, background: "transparent", color: String(element.color ?? "#172033"), fontFamily: String(element.fontFamily ?? "Arial"), fontSize: Number(element.fontSize ?? 14)*scale, textAlign: (element.textAlign as "left"|"center"|"right") ?? "left", padding: 3 }} />;
                  if (element.kind === "image" || element.kind === "stamp") {
                    const src = assetUrl(data.manifest, data.assets, String(element.assetPath));
                    return src ? <img {...common} alt={element.kind === "stamp" ? "Cachet" : "Image du document"} draggable={false} src={src} style={{ ...style, objectFit: "contain" }} /> : null;
                  }
                  if (element.kind === "shape") return <div {...common} style={{ ...style, border: `${Number(element.strokeWidth ?? 1)}px solid ${String(element.stroke ?? "#385987")}`, background: String(element.fill ?? "transparent"), borderRadius: element.shape === "ellipse" ? "50%" : 0 }} />;
                  if (element.kind === "table" && Array.isArray(element.rows)) return <div {...common} style={{ ...style, overflow: "hidden", fontSize: 10*scale, background: "#fff" }}>{(element.rows as unknown[][]).map((row, index) => <div key={index} style={{ display: "flex", borderBottom: "1px solid #ccd4df" }}>{row.map((cell, cellIndex) => <span key={cellIndex} style={{ flex: 1, padding: 3 }}>{String(cell ?? "")}</span>)}</div>)}</div>;
                  return null;
                })}
                {selected && selected.pageId === page.id ? <button type="button" aria-label="Redimensionner l’élément" onPointerDown={(event) => startDrag(event, selected, scale, "resize")} onClick={(event) => event.stopPropagation()} style={{ position: "absolute", left: (selected.x+selected.width)*scale-7, top: (selected.y+selected.height)*scale-7, width: 14, height: 14, border: "2px solid white", borderRadius: 3, background: "#4269e1", cursor: "nwse-resize", zIndex: 10000, padding: 0 }} /> : null}
              </div>
            </article>;
          })}
        </div>
      </div>
      <aside style={{ border: "1px solid var(--border, #dce2eb)", borderRadius: 12, padding: 14, position: "sticky", top: 12 }}>
        <h3 style={{ marginTop: 0 }}>Propriétés</h3>
        {selected ? <>
          <p className="muted" style={{ fontSize: 12 }}>{selected.kind.toUpperCase()} · {selected.id.slice(0, 8)}</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(["x","y","width","height","rotation"] as const).map((field) => <label key={field} style={{ display: "grid", gap: 4, fontSize: 12 }}>{field === "x" ? "Position X" : field === "y" ? "Position Y" : field === "width" ? "Largeur" : field === "height" ? "Hauteur" : "Rotation"}<input type="number" value={Number(selected[field] ?? 0)} min={field === "width" || field === "height" ? 12 : undefined} onChange={(event) => updateElement(selected.id, { [field]: Number(event.target.value) })} style={{ width: "100%", boxSizing: "border-box" }} /></label>)}
          </div>
          {selected.kind === "text" ? <>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Contenu<textarea value={String(selected.text ?? "")} onChange={(event) => updateElement(selected.id, { text: event.target.value })} rows={4} style={{ width: "100%" }} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Taille du texte<input type="number" min={6} max={144} value={Number(selected.fontSize ?? 14)} onChange={(event) => updateElement(selected.id, { fontSize: clamp(Number(event.target.value),6,144) })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Police<select value={String(selected.fontFamily ?? "Arial")} onChange={(event) => updateElement(selected.id, { fontFamily: event.target.value })}><option>Arial</option><option>Helvetica</option><option>Georgia</option><option>Times New Roman</option><option>Courier New</option></select></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Couleur<input type="color" value={String(selected.color ?? "#172033")} onChange={(event) => updateElement(selected.id, { color: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Alignement<select value={String(selected.textAlign ?? "left")} onChange={(event) => updateElement(selected.id, { textAlign: event.target.value })}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label>
          </> : null}
          {selected.kind === "shape" ? <>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Fond<input type="color" value={String(selected.fill ?? "#ffffff")} onChange={(event) => updateElement(selected.id, { fill: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Contour<input type="color" value={String(selected.stroke ?? "#385987")} onChange={(event) => updateElement(selected.id, { stroke: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Épaisseur<input type="number" min={0} max={20} value={Number(selected.strokeWidth ?? 1)} onChange={(event) => updateElement(selected.id, { strokeWidth: clamp(Number(event.target.value),0,20) })} /></label>
          </> : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 14 }}><button className="quiet-button" type="button" onClick={duplicateSelected}>Dupliquer</button><button className="quiet-button" type="button" onClick={deleteSelected}>Supprimer</button></div>
        </> : <p className="muted">Sélectionnez un élément sur la page pour modifier sa position, sa taille et ses propriétés.</p>}
      </aside>
    </div>
    <p className="muted">Déplacez les éléments à la souris ou au toucher. Le carré bleu en bas à droite sert à redimensionner. Chaque enregistrement crée une version immuable ; l’historique conserve les versions précédentes.</p>
  </section>;
}
