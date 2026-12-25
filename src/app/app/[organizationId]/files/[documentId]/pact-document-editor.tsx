"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { PactManifest } from "@/lib/pact-package";
import { stampTemplatePresets } from "@/lib/document-template-catalog";

type Payload = { document: { id: string; title: string }; version: number; checksum: string; manifest: Omit<PactManifest, "document"> & { document: Omit<PactManifest["document"], "elements"> & { elements: ElementData[] } }; assets: Record<string, string> };
type ElementData = Record<string, unknown> & { id: string; pageId: string; kind: string; x: number; y: number; width: number; height: number };
type DragState = { ids: string[]; mode: "move" | "resize"; pointerX: number; pointerY: number; scale: number; items: Array<{ id: string; x: number; y: number; width: number; height: number }> };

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
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showGuides, setShowGuides] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [stampPresetId, setStampPresetId] = useState<string>(stampTemplatePresets[0].id);
  const [addingStamp, setAddingStamp] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [signatureHasInk, setSignatureHasInk] = useState(false);
  const signatureCanvas = useRef<HTMLCanvasElement>(null);
  const signatureDrawing = useRef(false);
  const drag = useRef<DragState | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const ocrFileInput = useRef<HTMLInputElement>(null);
  const undoStack = useRef<string[]>([]);
  const redoStack = useRef<string[]>([]);
  const clipboard = useRef<ElementData | null>(null);

  function remember() {
    if (!data) return;
    undoStack.current.push(JSON.stringify(data));
    if (undoStack.current.length > 20) undoStack.current.shift();
    redoStack.current = [];
  }
  function undo() {
    const previous = undoStack.current.pop();
    if (!previous || !data) return;
    redoStack.current.push(JSON.stringify(data));
    setData(JSON.parse(previous) as Payload);
    setNotice("Modification annulée.");
  }
  function redo() {
    const next = redoStack.current.pop();
    if (!next || !data) return;
    undoStack.current.push(JSON.stringify(data));
    setData(JSON.parse(next) as Payload);
    setNotice("Modification rétablie.");
  }
  function handleEditorKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    const editingText = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
    const modifier = event.ctrlKey || event.metaKey;
    if (modifier && event.key.toLowerCase() === "z" && !editingText) { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
    if (modifier && event.key.toLowerCase() === "y" && !editingText) { event.preventDefault(); redo(); return; }
    if (modifier && event.key.toLowerCase() === "a" && !editingText) { event.preventDefault(); selectAllOnPage(); return; }
    if (modifier && event.key.toLowerCase() === "d" && !editingText) { event.preventDefault(); duplicateSelected(); return; }
    if (modifier && event.key.toLowerCase() === "c" && !editingText && selected) { event.preventDefault(); clipboard.current = { ...selected }; setNotice("Élément copié."); return; }
    if (modifier && event.key.toLowerCase() === "v" && !editingText && clipboard.current) { event.preventDefault(); const copy = clipboard.current; addElement({ ...copy, id: crypto.randomUUID(), x: copy.x + 18, y: copy.y + 18, zIndex: (Number(copy.zIndex) || 0) + 1 }); return; }
    if (!editingText && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) && selectedIds.length > 0) {
      event.preventDefault();
      const step = event.shiftKey || snapToGrid ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      const movable = (elements ?? []).filter((item) => selectedIds.includes(item.id) && item.locked !== true);
      if (movable.length > 0) {
        remember();
        setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, elements: previous.manifest.document.elements.map((element) => {
          if (!selectedIds.includes(element.id) || element.locked === true) return element;
          const x = Math.max(0, element.x + dx);
          const y = Math.max(0, element.y + dy);
          return { ...element, x: snapToGrid ? Math.round(x / 10) * 10 : x, y: snapToGrid ? Math.round(y / 10) * 10 : y };
        }) } } }) : previous);
        setNotice("Position ajustée. Enregistrez pour conserver la modification.");
      }
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !editingText && selected) { event.preventDefault(); deleteSelected(); }
  }

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/${documentId}`, { credentials: "same-origin", cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Ouverture impossible.");
      setData(result as Payload); setSelectedId(null); setSelectedIds([]); setActivePageId(result.manifest.document.pages[0]?.id ?? null); undoStack.current = []; redoStack.current = [];
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Ouverture impossible."); }
    finally { setLoading(false); }
  }, [organizationId, documentId]);
  useEffect(() => { void load(); }, [load]);

  const elements = data?.manifest.document.elements as ElementData[] | undefined;
  const selected = elements?.find((element) => element.id === selectedId) ?? null;
  function updateElement(id: string, patch: Record<string, unknown>) {
    if (!drag.current) remember();
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: {
      ...previous.manifest.document,
      elements: previous.manifest.document.elements.map((element) => element.id === id ? { ...element, ...patch } : element),
    } } }) : previous);
    setNotice("Modifications non enregistrées.");
  }
  function addElement(element: Record<string, unknown> & { id: string }) {
    if (!data) return;
    remember();
    const page = data.manifest.document.pages.find((item) => item.id === activePageId) ?? data.manifest.document.pages[0];
    if (!page) return;
    const complete: ElementData = { kind: "shape", pageId: page.id, x: 42, y: 42, width: 220, height: 60, rotation: 0, zIndex: data.manifest.document.elements.length + 1, ...element } as ElementData;
    setData({ ...data, manifest: { ...data.manifest, document: { ...data.manifest.document, elements: [...data.manifest.document.elements, complete] } } });
    setSelectedId(element.id); setNotice("Élément ajouté. Enregistrez pour créer une nouvelle version.");
  }
  function addText() {
    addElement({ id: crypto.randomUUID(), kind: "text", text: "Nouveau texte", fontSize: 18, fontFamily: "Arial", color: "#172033", textAlign: "left" });
  }

  async function importOcrText(file?: File) {
    if (!file || !data || ocrBusy) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 18 * 1024 * 1024) {
      setError("Choisissez une image PNG, JPEG ou WebP de 18 Mo maximum.");
      return;
    }
    setOcrBusy(true);
    setError("");
    setNotice("Préparation du moteur OCR…");
    let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | null = null;
    try {
      const bitmap = await createImageBitmap(file);
      const imageWidth = bitmap.width;
      const imageHeight = bitmap.height;
      bitmap.close();
      if (imageWidth * imageHeight > 18_000_000) throw new Error("Image trop grande : 18 mégapixels maximum.");
      worker = await (await import("tesseract.js")).createWorker("fra+eng");
      setNotice("Lecture de l’image en français et en anglais dans votre navigateur…");
      const result = await worker.recognize(file, {}, { blocks: true, text: true });
      const lines = (result.data.blocks ?? []).flatMap((block) =>
        block.paragraphs.flatMap((paragraph) => paragraph.lines),
      ).filter((line) => line.text.trim().length > 0 && line.confidence >= 18).slice(0, 200);
      if (!lines.length) throw new Error("Aucune ligne exploitable détectée. Essayez une image plus nette.");
      const page = data.manifest.document.pages.find((item) => item.id === activePageId) ?? data.manifest.document.pages[0];
      if (!page) throw new Error("Aucune page active.");
      const margin = 28;
      const usableWidth = Math.max(1, page.widthPt - margin * 2);
      const usableHeight = Math.max(1, page.heightPt - margin * 2);
      const scaleX = usableWidth / imageWidth;
      const scaleY = usableHeight / imageHeight;
      const baseZ = data.manifest.document.elements.length;
      const imported = lines.map((line, index) => {
        const x = clamp(margin + line.bbox.x0 * scaleX, 0, page.widthPt - 12);
        const y = clamp(margin + line.bbox.y0 * scaleY, 0, page.heightPt - 12);
        const width = Math.max(12, Math.min(page.widthPt - x, (line.bbox.x1 - line.bbox.x0) * scaleX + 8));
        const height = Math.max(12, Math.min(page.heightPt - y, (line.bbox.y1 - line.bbox.y0) * scaleY + 5));
        return {
          id: crypto.randomUUID(), pageId: page.id, kind: "text", text: line.text.trim(),
          x, y, width, height, rotation: 0, zIndex: baseZ + index + 1,
          fontSize: clamp(height * 0.72, 7, 24), fontFamily: "Arial", color: "#172033", textAlign: "left",
          label: `OCR · ligne ${index + 1}`,
        } satisfies ElementData;
      });
      remember();
      setData((previous) => previous ? ({
        ...previous,
        manifest: { ...previous.manifest, document: {
          ...previous.manifest.document,
          elements: [...previous.manifest.document.elements, ...imported],
        } },
      }) : previous);
      setActivePageId(page.id);
      setSelectedId(imported[0]?.id ?? null);
      setSelectedIds(imported.map((item) => item.id));
      setNotice(`${imported.length} ligne(s) OCR ajoutée(s) comme blocs de texte modifiables. Vérifiez la mise en page puis enregistrez la version .pact.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lecture OCR impossible.");
      setNotice("");
    } finally {
      if (worker) await worker.terminate();
      setOcrBusy(false);
      if (ocrFileInput.current) ocrFileInput.current.value = "";
    }
  }
  function addRectangle() {
    addElement({ id: crypto.randomUUID(), kind: "shape", shape: "rectangle", width: 180, height: 90, fill: "#e8eef8", stroke: "#385987", strokeWidth: 2 });
  }
  async function addImage(file?: File, elementKind: "image" | "stamp" = "image", elementLabel?: string) {
    if (!file) return;
    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError("Choisissez une image PNG, JPEG ou WebP de 10 Mio maximum."); return;
    }
    try {
      let sourceFile = file;
      if (file.type === "image/webp") {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Conversion d’image indisponible.");
        context.drawImage(bitmap, 0, 0); bitmap.close();
        const pngBlob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Conversion WebP impossible.")), "image/png"));
        sourceFile = new File([pngBlob], file.name.replace(/\.webp$/i, ".png"), { type: "image/png" });
      }
      const encoded = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Lecture de l’image impossible."));
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.readAsDataURL(sourceFile);
      });
      if (!encoded) throw new Error("Image vide.");
      const id = crypto.randomUUID();
      const extension = sourceFile.type === "image/png" ? "png" : "jpg";
      const assetPath = `assets/${id}.${extension}`;
      const rawBytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      const digest = await crypto.subtle.digest("SHA-256", rawBytes);
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const assetMetadata = { path: assetPath, mediaType: sourceFile.type as "image/png" | "image/jpeg", sizeBytes: rawBytes.byteLength, sha256 };
      remember();
      setData((previous) => previous ? ({ ...previous, assets: { ...previous.assets, [assetPath]: encoded }, manifest: { ...previous.manifest, assets: [...previous.manifest.assets, assetMetadata], document: {
        ...previous.manifest.document,
        elements: [...previous.manifest.document.elements, { id, pageId: activePageId ?? previous.manifest.document.pages[0]?.id, kind: elementKind, ...(elementLabel ? { label: elementLabel } : {}), assetPath, x: 48, y: 48, width: elementKind === "stamp" ? 180 : 220, height: elementKind === "stamp" ? 120 : 150, rotation: 0, zIndex: previous.manifest.document.elements.length + 1 }],
      } } }) : previous);
      setSelectedId(id); setSelectedIds([id]); setNotice(elementLabel ? `${elementLabel} insérée dans le document .pact.` : elementKind === "stamp" ? "Cachet ajouté au document .pact. Vous pouvez le déplacer et le redimensionner." : "Image insérée. Enregistrez pour conserver la modification.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Insertion impossible."); }
    if (fileInput.current) fileInput.current.value = "";
  }
  function signaturePoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = signatureCanvas.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (canvas.width / rect.width), y: (event.clientY - rect.top) * (canvas.height / rect.height) };
  }
  function startSignatureStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = signatureCanvas.current;
    const point = signaturePoint(event);
    const context = canvas?.getContext("2d");
    if (!canvas || !point || !context) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    signatureDrawing.current = true;
    context.beginPath(); context.moveTo(point.x, point.y);
    context.lineWidth = 5; context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = "#172033";
    context.lineTo(point.x + 0.1, point.y + 0.1); context.stroke();
    setSignatureHasInk(true);
  }
  function continueSignatureStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!signatureDrawing.current) return;
    const point = signaturePoint(event);
    const context = signatureCanvas.current?.getContext("2d");
    if (!point || !context) return;
    event.preventDefault(); context.lineTo(point.x, point.y); context.stroke();
  }
  function finishSignatureStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    signatureDrawing.current = false;
    if (signatureCanvas.current?.hasPointerCapture(event.pointerId)) signatureCanvas.current.releasePointerCapture(event.pointerId);
  }
  function clearSignature() {
    const canvas = signatureCanvas.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureHasInk(false);
  }
  async function insertSignature() {
    const canvas = signatureCanvas.current;
    if (!canvas || !signatureHasInk) return;
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) { setError("La création de l’image de signature a échoué."); return; }
    await addImage(new File([png], "signature-manuscrite.png", { type: "image/png" }), "image", "Signature manuscrite");
    setSignatureOpen(false); setSignatureHasInk(false);
  }
  async function addStampPreset() {
    const preset = stampTemplatePresets.find((item) => item.id === stampPresetId);
    if (!preset || addingStamp) return;
    setAddingStamp(true);
    setError("");
    try {
      const ink = ({ navy: "#183B63", black: "#242424", green: "#26734D", red: "#A83232" } as const)[preset.color];
      const shape = preset.shape === "circle"
        ? '<circle cx="300" cy="180" r="145" />'
        : preset.shape === "oval"
          ? '<ellipse cx="300" cy="180" rx="255" ry="135" />'
          : '<rect x="48" y="72" width="504" height="216" rx="10" />';
      const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360" viewBox="0 0 600 360"><g fill="none" stroke="${ink}" stroke-width="8">${shape}</g><g fill="${ink}" font-family="Arial,sans-serif" text-anchor="middle"><text x="300" y="137" font-size="25" font-weight="700" letter-spacing="2">${escapeXml(preset.topLine)}</text><text x="300" y="194" font-size="36" font-weight="800">${escapeXml(preset.centerText)}</text><text x="300" y="237" font-size="21" font-weight="700" letter-spacing="1">${escapeXml(preset.bottomLine)}</text></g></svg>`;
      const bitmap = await createImageBitmap(new Blob([svg], { type: "image/svg+xml" }));
      const canvas = document.createElement("canvas");
      canvas.width = 1200; canvas.height = 720;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Rendu du cachet indisponible.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Export PNG du cachet impossible.")), "image/png"));
      await addImage(new File([png], `${preset.id}.png`, { type: "image/png" }), "stamp");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création du cachet impossible.");
    } finally {
      setAddingStamp(false);
    }
  }
  function updateActivePage(patch: Partial<PactManifest["document"]["pages"][number]>) {
    if (!data || !activePageId) return;
    remember();
    setData((previous) => previous ? ({
      ...previous,
      manifest: {
        ...previous.manifest,
        document: {
          ...previous.manifest.document,
          pages: previous.manifest.document.pages.map((page) => page.id === activePageId ? { ...page, ...patch } : page),
        },
      },
    }) : previous);
    setNotice("Paramètres de page modifiés. Enregistrez pour créer une version.");
  }

  function setPageFormat(format: "A4" | "A5" | "Letter" | "Legal") {
    const dimensions = { A4: [595, 842], A5: [420, 595], Letter: [612, 792], Legal: [612, 1008] } as const;
    const page = data?.manifest.document.pages.find((item) => item.id === activePageId);
    if (!page) return;
    const [portraitWidth, portraitHeight] = dimensions[format];
    const landscape = page.orientation === "landscape";
    updateActivePage({ widthPt: landscape ? portraitHeight : portraitWidth, heightPt: landscape ? portraitWidth : portraitHeight });
  }

  function setPageOrientation(orientation: "portrait" | "landscape") {
    const page = data?.manifest.document.pages.find((item) => item.id === activePageId);
    if (!page || page.orientation === orientation) return;
    updateActivePage({ orientation, widthPt: page.heightPt, heightPt: page.widthPt });
  }

  function addPage() {
    if (!data || data.manifest.document.pages.length >= 100) return;
    remember();
    const page = { id: crypto.randomUUID(), widthPt: 595, heightPt: 842, orientation: "portrait" as const, background: "#ffffff" };
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, pages: [...previous.manifest.document.pages, page] } } }) : previous);
    setActivePageId(page.id); setSelectedId(null); setNotice("Nouvelle page A4 ajoutée. Enregistrez pour créer une version.");
  }
  function duplicateActivePage() {
    if (!data || !activePageId || data.manifest.document.pages.length >= 100) return;
    const source = data.manifest.document.pages.find((page) => page.id === activePageId);
    if (!source) return;
    remember();
    const pageId = crypto.randomUUID();
    const page = { ...source, id: pageId };
    const copies = data.manifest.document.elements.filter((element) => element.pageId === activePageId).map((element) => ({ ...element, id: crypto.randomUUID(), pageId }));
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, pages: [...previous.manifest.document.pages, page], elements: [...previous.manifest.document.elements, ...copies] } } }) : previous);
    setActivePageId(pageId); setSelectedId(null); setNotice("Page dupliquée avec ses éléments. Enregistrez pour conserver la copie.");
  }
  function removeActivePage() {
    if (!data || !activePageId || data.manifest.document.pages.length <= 1) return;
    const remainingPages = data.manifest.document.pages.filter((page) => page.id !== activePageId);
    const nextPage = remainingPages[remainingPages.length - 1];
    remember();
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, pages: previous.manifest.document.pages.filter((page) => page.id !== activePageId), elements: previous.manifest.document.elements.filter((element) => element.pageId !== activePageId) } } }) : previous);
    setActivePageId(nextPage.id); setSelectedId(null); setNotice("Page et éléments associés supprimés. Les ressources non utilisées restent conservées dans le fichier.");
  }

  function selectAllOnPage() {
    if (!data || !activePageId) return;
    const ids = data.manifest.document.elements.filter((item) => item.pageId === activePageId).map((item) => item.id);
    setSelectedIds(ids); setSelectedId(ids[ids.length - 1] ?? null);
  }
  function toggleMultiSelection(element: ElementData) {
    setActivePageId(element.pageId);
    setSelectedIds((current) => {
      const next = current.includes(element.id) ? current.filter((id) => id !== element.id) : [...current, element.id];
      setSelectedId(next[next.length - 1] ?? null);
      return next;
    });
  }
  function duplicateSelected() {
    if (!selected || selectedIds.length > 1) return;
    const copy = { ...selected, id: crypto.randomUUID(), x: selected.x + 16, y: selected.y + 16, zIndex: (Number(selected.zIndex) || 0) + 1 };
    addElement(copy);
  }
  function changeLayer(direction: "front" | "forward" | "backward" | "back") {
    if (!data || !selected) return;
    const ordered = data.manifest.document.elements.filter((item) => item.pageId === selected.pageId).slice().sort((a, b) => Number(a.zIndex) - Number(b.zIndex));
    const index = ordered.findIndex((item) => item.id === selected.id);
    const target = direction === "front" ? ordered.length - 1 : direction === "back" ? 0 : clamp(index + (direction === "forward" ? 1 : -1), 0, ordered.length - 1);
    if (index < 0 || target === index) return;
    remember();
    const [moving] = ordered.splice(index, 1);
    ordered.splice(target, 0, moving);
    const ranks = new Map(ordered.map((item, rank) => [item.id, rank + 1]));
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, elements: previous.manifest.document.elements.map((item) => ranks.has(item.id) ? { ...item, zIndex: ranks.get(item.id) } : item) } } }) : previous);
    setNotice("Ordre des calques modifié. Enregistrez pour conserver les changements.");
  }
  function alignSelected(mode: "left" | "center" | "right" | "top" | "middle" | "bottom") {
    if (!selected || selected.locked === true || !data) return;
    const page = data.manifest.document.pages.find((item) => item.id === selected.pageId);
    if (!page) return;
    const targets = data.manifest.document.elements.filter((item) => selectedIds.includes(item.id) && item.pageId === selected.pageId && item.locked !== true);
    if (targets.length <= 1) {
      const patch = mode === "left" ? { x: 0 } : mode === "center" ? { x: Math.max(0, (page.widthPt - selected.width) / 2) } : mode === "right" ? { x: Math.max(0, page.widthPt - selected.width) } : mode === "top" ? { y: 0 } : mode === "middle" ? { y: Math.max(0, (page.heightPt - selected.height) / 2) } : { y: Math.max(0, page.heightPt - selected.height) };
      updateElement(selected.id, patch);
      return;
    }
    const minX = Math.min(...targets.map((item) => item.x));
    const minY = Math.min(...targets.map((item) => item.y));
    const maxX = Math.max(...targets.map((item) => item.x + item.width));
    const maxY = Math.max(...targets.map((item) => item.y + item.height));
    const dx = mode === "left" ? -minX : mode === "center" ? (page.widthPt - (maxX - minX)) / 2 - minX : mode === "right" ? page.widthPt - maxX : 0;
    const dy = mode === "top" ? -minY : mode === "middle" ? (page.heightPt - (maxY - minY)) / 2 - minY : mode === "bottom" ? page.heightPt - maxY : 0;
    remember();
    const ids = new Set(targets.map((item) => item.id));
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, elements: previous.manifest.document.elements.map((item) => ids.has(item.id) ? { ...item, x: Math.max(0, item.x + dx), y: Math.max(0, item.y + dy) } : item) } } }) : previous);
    setNotice("Sélection alignée sur la page. Enregistrez pour conserver les changements.");
  }
  function distributeSelected(axis: "horizontal" | "vertical") {
    if (!data || selectedIds.length < 3) return;
    const targets = data.manifest.document.elements.filter((item) => selectedIds.includes(item.id) && item.pageId === activePageId && item.locked !== true);
    if (targets.length < 3) return;
    const ordered = [...targets].sort((a, b) => axis === "horizontal" ? a.x - b.x : a.y - b.y);
    const start = axis === "horizontal" ? ordered[0].x : ordered[0].y;
    const last = ordered[ordered.length - 1];
    const end = axis === "horizontal" ? last.x + last.width : last.y + last.height;
    const occupied = ordered.reduce((sum, item) => sum + (axis === "horizontal" ? item.width : item.height), 0);
    const gap = (end - start - occupied) / (ordered.length - 1);
    if (!Number.isFinite(gap) || gap < 0) { setNotice("Impossible de répartir : les éléments se chevauchent trop."); return; }
    remember();
    let cursor = start;
    const positions = new Map<string, number>();
    for (const item of ordered) {
      positions.set(item.id, snapToGrid ? Math.round(cursor / 10) * 10 : cursor);
      cursor += (axis === "horizontal" ? item.width : item.height) + gap;
    }
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, elements: previous.manifest.document.elements.map((item) => {
      const coordinate = positions.get(item.id);
      if (coordinate === undefined) return item;
      return axis === "horizontal" ? { ...item, x: coordinate } : { ...item, y: coordinate };
    }) } } }) : previous);
    setNotice(axis === "horizontal" ? "Espacement horizontal réparti." : "Espacement vertical réparti.");
  }
  function deleteSelected() {
    if (!data || selectedIds.length === 0) return;
    remember();
    const removed = new Set(selectedIds);
    const remaining = data.manifest.document.elements.filter((element) => !removed.has(element.id));
    const usedPaths = new Set(remaining.filter((element) => element.kind === "image" || element.kind === "stamp").map((element) => String(element.assetPath)));
    const removedPaths = new Set(data.manifest.document.elements.filter((element) => removed.has(element.id) && typeof element.assetPath === "string").map((element) => String(element.assetPath)));
    const assets = { ...data.assets };
    for (const element of data.manifest.document.elements) {
      if (removed.has(element.id) && typeof element.assetPath === "string" && !usedPaths.has(element.assetPath)) delete assets[element.assetPath];
    }
    setData({ ...data, assets, manifest: { ...data.manifest, assets: data.manifest.assets.filter((asset) => !removedPaths.has(asset.path) || usedPaths.has(asset.path)), document: { ...data.manifest.document, elements: remaining } } });
    setSelectedId(null); setSelectedIds([]); setNotice(`${removed.size} élément(s) supprimé(s). Enregistrez pour conserver la modification.`);
  }
  function startDrag(event: ReactPointerEvent<HTMLElement>, element: ElementData, scale: number, mode: "move" | "resize") {
    if (event.button !== 0 || element.locked === true) return;
    event.preventDefault(); event.stopPropagation(); setActivePageId(element.pageId);
    const ids = mode === "move" && selectedIds.includes(element.id) ? selectedIds : [element.id];
    const movable = (elements ?? []).filter((item) => ids.includes(item.id) && item.pageId === element.pageId && item.locked !== true);
    setSelectedIds(ids); setSelectedId(element.id);
    remember();
    drag.current = { ids: movable.map((item) => item.id), mode, pointerX: event.clientX, pointerY: event.clientY, scale, items: movable.map((item) => ({ id: item.id, x: item.x, y: item.y, width: item.width, height: item.height })) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function movePointer(event: ReactPointerEvent<HTMLElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = (event.clientX - state.pointerX) / state.scale;
    const dy = (event.clientY - state.pointerY) / state.scale;
    setData((previous) => previous ? ({ ...previous, manifest: { ...previous.manifest, document: { ...previous.manifest.document, elements: previous.manifest.document.elements.map((element) => {
      const initial = state.items.find((item) => item.id === element.id);
      if (!initial) return element;
      return state.mode === "move" ? { ...element, x: Math.max(0, snapToGrid ? Math.round((initial.x + dx) / 10) * 10 : initial.x + dx), y: Math.max(0, snapToGrid ? Math.round((initial.y + dy) / 10) * 10 : initial.y + dy) } : { ...element, width: Math.max(12, initial.width + dx), height: Math.max(12, initial.height + dy) };
    }) } } }) : previous);
    setNotice("Modifications non enregistrées.");
  }
  function endPointer() { drag.current = null; }

  async function save(): Promise<boolean> {
    if (!data || saving || exporting) return false;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/${documentId}`, {
        method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ manifest: data.manifest, assets: data.assets, expectedVersion: data.version, expectedChecksum: data.checksum }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Enregistrement impossible.");
      setNotice(`Nouvelle version enregistrée : v${result.version} · SHA-256 ${String(result.checksum).slice(0, 16)}…`);
      await load();
      return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Enregistrement impossible."); return false; }
    finally { setSaving(false); }
  }

  async function exportNative() {
    if (!data || exporting || saving) return;
    setExporting(true); setError(""); setNotice("");
    try {
      const saved = await save();
      if (!saved) return;
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/export`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error ?? "Export .PACT impossible.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${data.manifest.document.title.trim().replace(/[^\\p{L}\\p{N}._-]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) || "document"}.pact`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      setNotice("Document enregistré puis exporté au format natif .PACT. Les pages, calques et ressources sont conservés.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Export .PACT impossible."); }
    finally { setExporting(false); }
  }

  if (loading) return <section className="workspace-section"><p>Ouverture du document PACT natif…</p></section>;
  if (error && !data) return <section className="workspace-section"><p className="auth-error" role="alert">{error}</p><button className="quiet-button" type="button" onClick={() => void load()}>Réessayer</button></section>;
  if (!data) return null;

  return <section className="workspace-section pact-editor" tabIndex={0} onKeyDown={handleEditorKeyDown} aria-label="Studio d’édition PACTORA">
    <div className="workspace-section-heading">
      <div><p className="eyebrow">STUDIO NATIF · FORMAT .PACT</p><h2>Éditeur du document</h2><p>Version v{data.version} · {data.manifest.document.pages.length} page(s) · {data.manifest.document.elements.length} élément(s)</p></div>
      <div className="workspace-actions">
        <button type="button" className="quiet-button" onClick={undo} disabled={undoStack.current.length === 0} title="Ctrl/Cmd + Z">Annuler</button>
        <button type="button" className="quiet-button" onClick={redo} disabled={redoStack.current.length === 0} title="Ctrl/Cmd + Y">Rétablir</button>
        <button type="button" className="quiet-button" onClick={addText}>+ Texte</button>
        <button type="button" className="quiet-button" onClick={addRectangle}>+ Forme</button>
        <button type="button" className="quiet-button" onClick={() => fileInput.current?.click()}>+ Image</button>
        <label className="quiet-button" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>Cachet <select aria-label="Modèle de cachet" value={stampPresetId} onChange={(event) => setStampPresetId(event.target.value)} style={{ maxWidth: 145 }}>{stampTemplatePresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
        <button type="button" className="quiet-button" onClick={() => void addStampPreset()} disabled={addingStamp}>{addingStamp ? "Création…" : "+ Ajouter le cachet"}</button>
        <input ref={ocrFileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void importOcrText(event.currentTarget.files?.[0])} />
        <button type="button" className="quiet-button" onClick={() => ocrFileInput.current?.click()} disabled={ocrBusy}>{ocrBusy ? "Lecture OCR…" : "Importer texte depuis une image (OCR)"}</button>
        <button type="button" className="quiet-button" onClick={() => { clearSignature(); setSignatureOpen(true); }}>Tracer une signature</button>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void addImage(event.target.files?.[0])} />
        <button type="button" className="quiet-button" onClick={() => void exportNative()} disabled={saving || exporting}>{exporting ? "Préparation .PACT…" : "Exporter .PACT ↗"}</button>
        <a className="quiet-button" href={`/api/organizations/${organizationId}/documents/pact/${documentId}/pdf`} download>Exporter PDF</a>
        <button type="button" className="primary-button" onClick={() => void save()} disabled={saving || exporting}>{saving ? "Enregistrement…" : "Enregistrer une version"}</button>
      </div>
    </div>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}{notice ? <p className="success-text" role="status">{notice}</p> : null}
    {signatureOpen ? <div role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setSignatureOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 20000, display: "grid", placeItems: "center", padding: 20, background: "rgba(12, 18, 30, .62)", backdropFilter: "blur(8px)" }}>
      <section role="dialog" aria-modal="true" aria-labelledby="pact-signature-title" style={{ width: "min(100%, 680px)", padding: 22, borderRadius: 18, background: "var(--surface, #fff)", color: "var(--foreground, #172033)", boxShadow: "0 24px 80px rgba(0,0,0,.28)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 12 }}><div><p className="eyebrow">STUDIO .PACT</p><h3 id="pact-signature-title" style={{ margin: "4px 0" }}>Signature manuscrite</h3><p className="muted" style={{ margin: 0, fontSize: 12 }}>Dessinez dans la zone. La signature sera ajoutée comme image modifiable au document.</p></div><button type="button" className="quiet-button" onClick={() => setSignatureOpen(false)}>Fermer</button></div>
        <div style={{ marginTop: 18, border: "1px solid var(--border, #dce2eb)", borderRadius: 12, overflow: "hidden", backgroundColor: "#fff", backgroundImage: "linear-gradient(45deg,#f0f2f5 25%,transparent 25%),linear-gradient(-45deg,#f0f2f5 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#f0f2f5 75%),linear-gradient(-45deg,transparent 75%,#f0f2f5 75%)", backgroundSize: "20px 20px", backgroundPosition: "0 0,0 10px,10px -10px,-10px 0" }}>
          <canvas ref={signatureCanvas} width={1000} height={320} aria-label="Zone de dessin de la signature" onPointerDown={startSignatureStroke} onPointerMove={continueSignatureStroke} onPointerUp={finishSignatureStroke} onPointerCancel={finishSignatureStroke} style={{ display: "block", width: "100%", height: "auto", touchAction: "none", cursor: "crosshair" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginTop: 14 }}><button type="button" className="quiet-button" onClick={clearSignature}>Effacer et recommencer</button><div style={{ display: "flex", gap: 8 }}><button type="button" className="quiet-button" onClick={() => setSignatureOpen(false)}>Annuler</button><button type="button" className="primary-button" onClick={() => void insertSignature()} disabled={!signatureHasInk}>Insérer la signature</button></div></div>
        <p className="muted" style={{ fontSize: 11, marginBottom: 0 }}>Cette fonction insère une image de signature. Elle ne constitue pas une signature électronique certifiée ni une preuve d’identité.</p>
      </section>
    </div> : null}
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 18, alignItems: "start" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <button className="quiet-button" type="button" onClick={addPage} disabled={data.manifest.document.pages.length >= 100}>+ Ajouter une page</button><button className="quiet-button" type="button" onClick={selectAllOnPage} disabled={!activePageId}>Tout sélectionner</button><button className="quiet-button" type="button" aria-pressed={snapToGrid} onClick={() => setSnapToGrid((value) => !value)}>{snapToGrid ? "Magnétisme : activé" : "Magnétisme : désactivé"}</button><button className="quiet-button" type="button" onClick={() => { setSelectedId(null); setSelectedIds([]); }} disabled={selectedIds.length === 0}>Désélectionner</button><button className="quiet-button" type="button" onClick={duplicateActivePage} disabled={!activePageId || data.manifest.document.pages.length >= 100}>Dupliquer la page</button><button className="quiet-button" type="button" onClick={removeActivePage} disabled={data.manifest.document.pages.length <= 1}>Supprimer la page</button>
          <span className="muted">Sélection : {selectedIds.length} élément(s)</span><span className="muted">Zoom</span><button className="quiet-button" type="button" onClick={() => setZoom((v) => clamp(v - .1, .5, 1.5))}>−</button><strong>{Math.round(zoom * 100)} %</strong><button className="quiet-button" type="button" onClick={() => setZoom((v) => clamp(v + .1, .5, 1.5))}>+</button><button className="quiet-button" type="button" onClick={() => setZoom(1)}>Réinitialiser</button><button className="quiet-button" type="button" aria-pressed={showGuides} onClick={() => setShowGuides((value) => !value)}>{showGuides ? "Masquer guides" : "Afficher guides"}</button>
        </div>
        <div className="pact-editor-pages">
          {data.manifest.document.pages.map((page, pageIndex) => {
            const scale = Math.min(760 / page.widthPt, 1.25) * zoom;
            const pageElements = (elements ?? []).filter((element) => element.pageId === page.id).slice().sort((a,b) => Number(a.zIndex)-Number(b.zIndex));
            return <article className="pact-editor-page" key={page.id}>
              <header><button type="button" className={activePageId === page.id ? "primary-button" : "quiet-button"} onClick={() => { setActivePageId(page.id); setSelectedId(null); setSelectedIds([]); }}>Page {pageIndex + 1}{activePageId === page.id ? " · active" : ""}</button><span>{page.widthPt} × {page.heightPt} pt</span></header>
              <div tabIndex={0} aria-label={`Zone de travail page ${pageIndex + 1}`} onPointerMove={movePointer} onPointerUp={endPointer} onPointerCancel={endPointer} onClick={() => { setSelectedId(null); setSelectedIds([]); }}
                style={{ position: "relative", width: page.widthPt * scale, height: page.heightPt * scale, maxWidth: "100%", background: page.background ?? "#fff", boxShadow: "0 8px 30px #18263b18", overflow: "hidden", touchAction: "none" }}>
                {showGuides ? <><div aria-hidden="true" style={{ pointerEvents: "none", position: "absolute", inset: "5%", border: "1px dashed #94a3b855", zIndex: 9998 }} /><div aria-hidden="true" style={{ pointerEvents: "none", position: "absolute", left: "50%", top: 0, bottom: 0, borderLeft: "1px dashed #94a3b855", zIndex: 9998 }} /><div aria-hidden="true" style={{ pointerEvents: "none", position: "absolute", top: "50%", left: 0, right: 0, borderTop: "1px dashed #94a3b855", zIndex: 9998 }} /></> : null}
                {pageElements.map((element) => {
                  const style: CSSProperties = { position: "absolute", left: element.x*scale, top: element.y*scale, width: element.width*scale, height: element.height*scale, transform: `rotate(${Number(element.rotation ?? 0)}deg)`, zIndex: Number(element.zIndex), boxSizing: "border-box", cursor: element.locked === true ? "not-allowed" : "move", outline: selectedIds.includes(element.id) ? "2px solid #4269e1" : "1px dashed #aab6c8", outlineOffset: 1 };
                  const common = { onPointerDown: (event: ReactPointerEvent<HTMLElement>) => { if (event.shiftKey) { event.preventDefault(); event.stopPropagation(); toggleMultiSelection(element); } else startDrag(event, element, scale, "move"); }, onClick: (event: ReactMouseEvent) => { event.stopPropagation(); if (event.shiftKey) return; if (!selectedIds.includes(element.id)) { setSelectedId(element.id); setSelectedIds([element.id]); } setActivePageId(element.pageId); } };
                  if (element.kind === "text") return <textarea key={element.id} {...common} onPointerDown={(event) => { if (event.shiftKey) { event.preventDefault(); toggleMultiSelection(element); } else if (event.altKey) startDrag(event, element, scale, "move"); else { setSelectedId(element.id); setSelectedIds([element.id]); } }} aria-label="Texte du document" value={String(element.text ?? "")} onChange={(event) => updateElement(element.id, { text: event.target.value })} style={{ ...style, resize: "none", border: 0, background: "transparent", color: String(element.color ?? "#172033"), fontFamily: String(element.fontFamily ?? "Arial"), fontSize: Number(element.fontSize ?? 14)*scale, textAlign: (element.textAlign as "left"|"center"|"right") ?? "left", padding: 3 }} />;
                  if (element.kind === "image" || element.kind === "stamp") {
                    const src = assetUrl(data.manifest, data.assets, String(element.assetPath));
                    return src ? <img key={element.id} {...common} alt={String(element.label ?? (element.kind === "stamp" ? "Cachet" : "Image du document"))} draggable={false} src={src} style={{ ...style, objectFit: "contain" }} /> : null;
                  }
                  if (element.kind === "shape") return <div key={element.id} {...common} style={{ ...style, border: `${Number(element.strokeWidth ?? 1)}px solid ${String(element.stroke ?? "#385987")}`, background: String(element.fill ?? "transparent"), borderRadius: element.shape === "ellipse" ? "50%" : 0 }} />;
                  if (element.kind === "table" && Array.isArray(element.rows)) return <div key={element.id} {...common} style={{ ...style, overflow: "hidden", fontSize: 10*scale, background: "#fff" }}>{(element.rows as unknown[][]).map((row, index) => <div key={index} style={{ display: "flex", borderBottom: "1px solid #ccd4df" }}>{row.map((cell, cellIndex) => <span key={cellIndex} style={{ flex: 1, padding: 3 }}>{String(cell ?? "")}</span>)}</div>)}</div>;
                  return null;
                })}
                {selected && selectedIds.length === 1 && selected.pageId === page.id ? <button type="button" aria-label="Redimensionner l’élément" onPointerDown={(event) => startDrag(event, selected, scale, "resize")} onClick={(event) => event.stopPropagation()} style={{ position: "absolute", left: (selected.x+selected.width)*scale-7, top: (selected.y+selected.height)*scale-7, width: 14, height: 14, border: "2px solid white", borderRadius: 3, background: "#4269e1", cursor: "nwse-resize", zIndex: 10000, padding: 0 }} /> : null}
              </div>
            </article>;
          })}
        </div>
      </div>
      <aside style={{ border: "1px solid var(--border, #dce2eb)", borderRadius: 12, padding: 14, position: "sticky", top: 12 }}>
        <h3 style={{ marginTop: 0 }}>Propriétés</h3>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}><button className="quiet-button" type="button" disabled={!selected} onClick={() => changeLayer("back")}>Tout derrière</button><button className="quiet-button" type="button" disabled={!selected} onClick={() => changeLayer("backward")}>Reculer</button><button className="quiet-button" type="button" disabled={!selected} onClick={() => changeLayer("forward")}>Avancer</button><button className="quiet-button" type="button" disabled={!selected} onClick={() => changeLayer("front")}>Tout devant</button></div>
        <div style={{ borderTop: "1px solid var(--border, #dce2eb)", paddingTop: 10, marginBottom: 12 }}><strong style={{ fontSize: 13 }}>Calques · {elements?.filter((item) => item.pageId === selected?.pageId).length ?? elements?.length ?? 0}</strong><div style={{ display: "grid", gap: 4, marginTop: 8, maxHeight: 190, overflowY: "auto" }}>{(elements ?? []).filter((item) => !selected || item.pageId === selected.pageId).slice().sort((a,b) => Number(b.zIndex)-Number(a.zIndex)).map((item) => <button key={item.id} type="button" className={selectedId === item.id ? "primary-button" : "quiet-button"} onClick={() => setSelectedId(item.id)} style={{ textAlign: "left", overflow: "hidden", textOverflow: "ellipsis" }}>{String(item.label ?? item.kind)} · {item.id.slice(0,8)}</button>)}</div></div>
        <div style={{ borderTop: "1px solid var(--border, #dce2eb)", paddingTop: 10, marginBottom: 12 }}><strong style={{ fontSize: 13 }}>Aligner sur la page</strong><div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 8 }}>{([["left","Gauche"],["center","Centre H"],["right","Droite"],["top","Haut"],["middle","Centre V"],["bottom","Bas"]] as const).map(([mode,label]) => <button key={mode} className="quiet-button" type="button" disabled={!selected} onClick={() => alignSelected(mode)}>{label}</button>)}</div></div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, margin: "-4px 0 12px" }}><button className="quiet-button" type="button" disabled={selectedIds.length < 3} onClick={() => distributeSelected("horizontal")}>Répartir horizontalement</button><button className="quiet-button" type="button" disabled={selectedIds.length < 3} onClick={() => distributeSelected("vertical")}>Répartir verticalement</button></div>
        {(() => {
          const activePage = data.manifest.document.pages.find((page) => page.id === activePageId);
          if (!activePage) return null;
          const dimensions = [activePage.widthPt, activePage.heightPt];
          const isA4 = dimensions.some((value) => Math.abs(value - 595) < 3) && dimensions.some((value) => Math.abs(value - 842) < 3);
          const isA5 = dimensions.some((value) => Math.abs(value - 420) < 3) && dimensions.some((value) => Math.abs(value - 595) < 3);
          const isLetter = dimensions.some((value) => Math.abs(value - 612) < 3) && dimensions.some((value) => Math.abs(value - 792) < 3);
          const isLegal = dimensions.some((value) => Math.abs(value - 612) < 3) && dimensions.some((value) => Math.abs(value - 1008) < 3);
          const format = isA4 ? "A4" : isA5 ? "A5" : isLetter ? "Letter" : isLegal ? "Legal" : "Custom";
          return <div style={{ borderTop: "1px solid var(--border, #dce2eb)", paddingTop: 10, marginBottom: 12 }}>
            <strong style={{ fontSize: 13 }}>Mise en page</strong>
            <label style={{ display: "grid", gap: 4, marginTop: 8, fontSize: 12 }}>Format papier
              <select value={format} onChange={(event) => { if (event.target.value !== "Custom") setPageFormat(event.target.value as "A4" | "A5" | "Letter" | "Legal"); }}>
                <option value="A4">A4</option><option value="A5">A5</option><option value="Letter">Letter</option><option value="Legal">Legal</option><option value="Custom" disabled>Personnalisé</option>
              </select>
            </label>
            <label style={{ display: "grid", gap: 4, marginTop: 8, fontSize: 12 }}>Orientation
              <select value={activePage.orientation} onChange={(event) => setPageOrientation(event.target.value as "portrait" | "landscape")}><option value="portrait">Portrait</option><option value="landscape">Paysage</option></select>
            </label>
            <label style={{ display: "grid", gap: 4, marginTop: 8, fontSize: 12 }}>Arrière-plan
              <input type="color" value={String(activePage.background ?? "#ffffff")} onChange={(event) => updateActivePage({ background: event.target.value })} />
            </label>
            <p className="muted" style={{ fontSize: 11 }}>{Math.round(activePage.widthPt)} × {Math.round(activePage.heightPt)} points</p>
          </div>;
        })()}
        {selected ? <>
          <p className="muted" style={{ fontSize: 12 }}>{selected.kind.toUpperCase()} · {selected.id.slice(0, 8)}{selected.locked === true ? " · VERROUILLÉ" : ""}</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(["x","y","width","height","rotation"] as const).map((field) => <label key={field} style={{ display: "grid", gap: 4, fontSize: 12 }}>{field === "x" ? "Position X" : field === "y" ? "Position Y" : field === "width" ? "Largeur" : field === "height" ? "Hauteur" : "Rotation"}<input type="number" value={Number(selected[field] ?? 0)} min={field === "width" || field === "height" ? 12 : undefined} disabled={selected.locked === true} onChange={(event) => updateElement(selected.id, { [field]: Number(event.target.value) })} style={{ width: "100%", boxSizing: "border-box" }} /></label>)}
          </div>
          {selected.kind === "text" ? <>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Contenu<textarea disabled={selected.locked === true} value={String(selected.text ?? "")} onChange={(event) => updateElement(selected.id, { text: event.target.value })} rows={4} style={{ width: "100%" }} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Taille du texte<input disabled={selected.locked === true} type="number" min={6} max={144} value={Number(selected.fontSize ?? 14)} onChange={(event) => updateElement(selected.id, { fontSize: clamp(Number(event.target.value),6,144) })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Police<select disabled={selected.locked === true} value={String(selected.fontFamily ?? "Arial")} onChange={(event) => updateElement(selected.id, { fontFamily: event.target.value })}><option>Arial</option><option>Helvetica</option><option>Georgia</option><option>Times New Roman</option><option>Courier New</option></select></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Couleur<input disabled={selected.locked === true} type="color" value={String(selected.color ?? "#172033")} onChange={(event) => updateElement(selected.id, { color: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Alignement<select disabled={selected.locked === true} value={String(selected.textAlign ?? "left")} onChange={(event) => updateElement(selected.id, { textAlign: event.target.value })}><option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option></select></label>
          </> : null}
          {selected.kind === "shape" ? <>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Fond<input disabled={selected.locked === true} type="color" value={String(selected.fill ?? "#ffffff")} onChange={(event) => updateElement(selected.id, { fill: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Contour<input disabled={selected.locked === true} type="color" value={String(selected.stroke ?? "#385987")} onChange={(event) => updateElement(selected.id, { stroke: event.target.value })} /></label>
            <label style={{ display: "grid", gap: 4, marginTop: 10, fontSize: 12 }}>Épaisseur<input disabled={selected.locked === true} type="number" min={0} max={20} value={Number(selected.strokeWidth ?? 1)} onChange={(event) => updateElement(selected.id, { strokeWidth: clamp(Number(event.target.value),0,20) })} /></label>
          </> : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 14 }}><button className="quiet-button" type="button" aria-pressed={selected.locked === true} onClick={() => updateElement(selected.id, { locked: selected.locked !== true })}>{selected.locked === true ? "Déverrouiller" : "Verrouiller"}</button><button className="quiet-button" type="button" disabled={selected.locked === true || selectedIds.length > 1} onClick={duplicateSelected}>Dupliquer</button><button className="quiet-button" type="button" onClick={deleteSelected}>Supprimer</button></div>
        </> : <p className="muted">Sélectionnez un élément sur la page pour modifier sa position, sa taille et ses propriétés.</p>}
      </aside>
    </div>
    <p className="muted">Déplacez les éléments à la souris ou au toucher. Maj+clic permet de sélectionner plusieurs éléments ; ils se déplacent ensemble et peuvent être alignés sur la page. Le carré bleu en bas à droite sert à redimensionner. Raccourcis : Ctrl/Cmd+Z annuler, Ctrl/Cmd+Y rétablir, Ctrl/Cmd+D dupliquer, Ctrl/Cmd+C puis V copier-coller, Suppr supprimer. Chaque enregistrement crée une version immuable ; l’historique conserve les versions précédentes.</p>
  </section>;
}
