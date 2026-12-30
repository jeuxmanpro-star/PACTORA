"use client";

import {
  useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState,
  type ChangeEvent, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode,
} from "react";
import styles from "./stamp-designer.module.css";
import { stampTemplatePresets } from "@/lib/document-template-catalog";
import {
  createBlankStampDesign, createStampElement, createStampElementId, designFromPreset, fitFontSize, parseStampDesign,
  renderStampSvg, serializeStampDesign, stampBorderStyles, stampCanvasFormats, stampDesignSchema, stampFileName,
  stampFonts, stampFrameShapes, stampInkPalette, stampOrnaments, STAMP_MAX_ELEMENTS, STAMP_MAX_IMAGE_DATA_URL_LENGTH,
  type StampBorderStyle, type StampDesign, type StampElement, type StampFontKey, type StampFrameShape, type StampOrnamentKind,
} from "@/lib/stamp-design";

type SaveResult = { success?: string; error?: string };
type Tab = "models" | "add" | "element" | "stamp";
type Backdrop = "checker" | "white" | "paper";
type View = { zoom: number; x: number; y: number };

const MIN_ZOOM = 0.08;
const MAX_ZOOM = 8;
const HISTORY_LIMIT = 100;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

/* ------------------------------ history ------------------------------ */

interface History { past: StampDesign[]; present: StampDesign; future: StampDesign[]; lastKey: string | null; lastAt: number }
type HistoryAction =
  | { type: "commit"; design: StampDesign; key?: string; at: number }
  | { type: "transient"; design: StampDesign }
  | { type: "checkpoint"; before: StampDesign }
  | { type: "undo" } | { type: "redo" };

function historyReducer(state: History, action: HistoryAction): History {
  switch (action.type) {
    case "commit": {
      // Consecutive edits of the same control (a slider drag, typing) collapse into one undo step.
      const merge = action.key !== undefined && action.key === state.lastKey && action.at - state.lastAt < 900;
      return {
        past: merge ? state.past : [...state.past, state.present].slice(-HISTORY_LIMIT),
        present: action.design, future: [], lastKey: action.key ?? null, lastAt: action.at,
      };
    }
    case "transient": return { ...state, present: action.design };
    case "checkpoint": return { ...state, past: [...state.past, action.before].slice(-HISTORY_LIMIT), future: [], lastKey: null };
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future], lastKey: null, lastAt: 0 };
    }
    case "redo": {
      const [next, ...rest] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.present], present: next, future: rest, lastKey: null, lastAt: 0 };
    }
  }
}

/* ------------------------------ helpers ------------------------------ */

const typeLabels: Record<StampElement["type"], string> = { frame: "Cadre", text: "Texte", arc: "Texte courbé", image: "Image", ornament: "Ornement" };

function elementLabel(el: StampElement): string {
  if (el.type === "text" || el.type === "arc") return `${typeLabels[el.type]} · ${el.text.replace(/\n/g, " ").slice(0, 26) || "(vide)"}`;
  if (el.type === "frame") return `Cadre · ${stampFrameShapes[el.shape]}`;
  if (el.type === "ornament") return `Ornement · ${stampOrnaments[el.kind]}`;
  return "Image";
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = filename;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function rasterize(design: StampDesign, pixelWidth: number): Promise<Blob> {
  const svg = renderStampSvg(design, { pixelWidth });
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.decoding = "async"; image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = pixelWidth; canvas.height = Math.round((pixelWidth * design.height) / design.width);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("png")), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("read"));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("image"));
    image.src = src;
  });
}

function Range({ label, value, min, max, step = 1, unit = "", onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void }) {
  return <label className={styles.field}><span>{label} · {round(value, step < 1 ? 2 : 0)}{unit}</span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <label className={styles.field}><span>{label}</span>
    <input type="number" inputMode="decimal" min={min} max={max} value={round(value)} onChange={(event) => {
      const next = Number(event.target.value);
      if (event.target.value !== "" && Number.isFinite(next)) onChange(clamp(next, min, max));
    }} /></label>;
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className={styles.check}><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />{label}</label>;
}

/* ------------------------------ component ------------------------------ */

export function StampDesigner({ organizationName, draftKey, initialDesign, onSaveToLibrary }: {
  organizationName: string;
  /** localStorage key used to keep the work in progress on this device. */
  draftKey: string;
  initialDesign?: StampDesign | null;
  onSaveToLibrary: (file: File, name: string, designJson: string) => Promise<SaveResult>;
}) {
  const [history, dispatch] = useReducer(historyReducer, undefined, (): History => ({
    past: [], present: initialDesign ?? designFromPreset(stampTemplatePresets[0], organizationName), future: [], lastKey: null, lastAt: 0,
  }));
  const design = history.present;
  const designRef = useRef(design);
  designRef.current = design;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("models");
  const [view, setView] = useState<View>({ zoom: 0.5, x: 0, y: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [showGuides, setShowGuides] = useState(false);
  const [snap, setSnap] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [exportWidth, setExportWidth] = useState(2000);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "circle" | "oval" | "rectangle">("all");
  const [search, setSearch] = useState("");
  const [selectionBox, setSelectionBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const templateInputRef = useRef<HTMLInputElement>(null);
  const replaceImageId = useRef<string | null>(null);

  const selected = design.elements.find((el) => el.id === selectedId) ?? null;
  const info = useCallback((text: string) => setMessage({ text, tone: "info" }), []);
  const fail = useCallback((text: string) => setMessage({ text, tone: "error" }), []);

  /* ---- design updates ---- */
  const commit = useCallback((next: StampDesign, key?: string) => dispatch({ type: "commit", design: next, key, at: Date.now() }), []);
  const patchDesign = useCallback((patch: Partial<StampDesign>, key?: string) => commit({ ...designRef.current, ...patch }, key), [commit]);
  const patchElement = useCallback((id: string, patch: Record<string, unknown>, key?: string) => {
    const current = designRef.current;
    commit({ ...current, elements: current.elements.map((el) => el.id === id ? { ...el, ...patch } as StampElement : el) }, key ? `${id}:${key}` : undefined);
  }, [commit]);

  const addElement = useCallback((element: StampElement) => {
    const current = designRef.current;
    if (current.elements.length >= STAMP_MAX_ELEMENTS) { fail(`Un tampon peut contenir ${STAMP_MAX_ELEMENTS} éléments au maximum.`); return; }
    commit({ ...current, elements: [...current.elements, element] });
    setSelectedId(element.id); setTab("element");
    info(`${typeLabels[element.type]} ajouté. Déplacez-le sur le tampon ou réglez-le dans l’onglet Élément.`);
  }, [commit, fail, info]);

  const removeElement = useCallback((id: string) => {
    const current = designRef.current;
    commit({ ...current, elements: current.elements.filter((el) => el.id !== id) });
    setSelectedId((value) => value === id ? null : value);
  }, [commit]);

  const duplicateElement = useCallback((id: string) => {
    const current = designRef.current;
    const source = current.elements.find((el) => el.id === id);
    if (!source) return;
    addElement({ ...source, id: createStampElementId(current.elements.map((el) => el.id)), x: source.x + 30, y: source.y + 30 });
  }, [addElement]);

  const moveLayer = useCallback((id: string, direction: 1 | -1) => {
    const current = designRef.current;
    const index = current.elements.findIndex((el) => el.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.elements.length) return;
    const elements = [...current.elements];
    [elements[index], elements[target]] = [elements[target], elements[index]];
    commit({ ...current, elements });
  }, [commit]);

  /* ---- view (zoom + pan) ---- */
  const zoomAt = useCallback((nextZoom: number, px: number, py: number) => {
    setView((current) => {
      const zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
      const k = zoom / current.zoom;
      return { zoom, x: px - (px - current.x) * k, y: py - (py - current.y) * k };
    });
  }, []);
  const zoomCentered = useCallback((factor: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    zoomAt(viewRef.current.zoom * factor, viewport.clientWidth / 2, viewport.clientHeight / 2);
  }, [zoomAt]);
  const fitView = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const { width, height } = designRef.current;
    const zoom = clamp(Math.min((viewport.clientWidth - 56) / width, (viewport.clientHeight - 56) / height), MIN_ZOOM, MAX_ZOOM);
    setView({ zoom, x: (viewport.clientWidth - width * zoom) / 2, y: (viewport.clientHeight - height * zoom) / 2 });
  }, []);
  useLayoutEffect(() => { fitView(); }, [fitView, design.width, design.height]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    let width = viewport.clientWidth;
    const observer = new ResizeObserver(() => { if (viewport.clientWidth !== width) { width = viewport.clientWidth; fitView(); } });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [fitView]);

  // Native listener: React's onWheel is passive, so the page would scroll behind the canvas.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const dy = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
      zoomAt(viewRef.current.zoom * Math.exp(-dy * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  /* ---- draft on this device ---- */
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (draftLoaded.current) return;
    draftLoaded.current = true;
    try {
      const stored = window.localStorage.getItem(draftKey);
      if (!stored) return;
      const parsed = parseStampDesign(stored);
      if (parsed.ok) { dispatch({ type: "transient", design: parsed.design }); info("Votre tampon en cours a été restauré sur cet appareil."); }
    } catch { /* storage unavailable: start from the default model */ }
  }, [draftKey, info]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(draftKey, serializeStampDesign(design)); } catch { /* quota or private mode */ }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [design, draftKey]);

  /* ---- selection outline ---- */
  const svgMarkup = useMemo(() => renderStampSvg(design, { interactive: true, idPrefix: "editor-" }), [design]);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const node = selectedId ? stageRef.current?.querySelector(`[data-el-id="${selectedId}"]`) : null;
    if (!viewport || !node) { setSelectionBox(null); return; }
    const box = node.getBoundingClientRect();
    const origin = viewport.getBoundingClientRect();
    setSelectionBox({ left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height });
  }, [selectedId, svgMarkup, view]);

  /* ---- pointer gestures ---- */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: "move" | "resize" | "rotate"; id: string; before: StampDesign; start: StampElement; x: number; y: number; cx: number; cy: number; moved: boolean }
    | { kind: "pan"; x: number; y: number; view: View; moved: boolean }
    | { kind: "pinch"; distance: number; view: View; mx: number; my: number }
    | null>(null);

  function finishGesture() {
    const current = gesture.current;
    if (current && "before" in current && current.moved) dispatch({ type: "checkpoint", before: current.before });
    gesture.current = null;
    setSnap({ v: false, h: false });
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const origin = viewport.getBoundingClientRect();
    if (pointers.current.size === 2) {
      finishGesture();
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: "pinch", distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, view: viewRef.current, mx: (a.x + b.x) / 2 - origin.left, my: (a.y + b.y) / 2 - origin.top };
      return;
    }
    const target = event.target as Element;
    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as "resize" | "rotate" | undefined;
    const id = handle ? selectedId : target.closest<SVGElement>("[data-el-id]")?.getAttribute("data-el-id") ?? null;
    const element = id ? designRef.current.elements.find((el) => el.id === id) : undefined;
    if (!element) {
      gesture.current = { kind: "pan", x: event.clientX, y: event.clientY, view: viewRef.current, moved: false };
      return;
    }
    const box = stageRef.current?.querySelector(`[data-el-id="${element.id}"]`)?.getBoundingClientRect();
    setSelectedId(element.id);
    if (tab === "models") setTab("element");
    gesture.current = {
      kind: handle ?? "move", id: element.id, before: designRef.current, start: element, x: event.clientX, y: event.clientY,
      cx: box ? box.left + box.width / 2 : event.clientX, cy: box ? box.top + box.height / 2 : event.clientY, moved: false,
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current;
    if (!current) return;
    if (current.kind === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const zoom = clamp(current.view.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / current.distance), MIN_ZOOM, MAX_ZOOM);
      const k = zoom / current.view.zoom;
      setView({ zoom, x: current.mx - (current.mx - current.view.x) * k, y: current.my - (current.my - current.view.y) * k });
      return;
    }
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 3) return;
    current.moved = true;
    if (current.kind === "pan") { setView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy }); return; }
    const base = designRef.current;
    let patch: Partial<StampElement>;
    if (current.kind === "move") {
      // Screen movement → design units, undoing the zoom and the stamp's overall tilt.
      const angle = (-base.tilt * Math.PI) / 180;
      const ux = dx / viewRef.current.zoom;
      const uy = dy / viewRef.current.zoom;
      let x = current.start.x + ux * Math.cos(angle) - uy * Math.sin(angle);
      let y = current.start.y + ux * Math.sin(angle) + uy * Math.cos(angle);
      const threshold = 7 / viewRef.current.zoom;
      const snapV = !event.altKey && Math.abs(x - base.width / 2) < threshold;
      const snapH = !event.altKey && Math.abs(y - base.height / 2) < threshold;
      if (snapV) x = base.width / 2;
      if (snapH) y = base.height / 2;
      setSnap({ v: snapV, h: snapH });
      patch = { x: clamp(round(x), -base.width, base.width * 2), y: clamp(round(y), -base.height, base.height * 2) };
    } else if (current.kind === "resize") {
      const startDistance = Math.hypot(current.x - current.cx, current.y - current.cy) || 1;
      const distance = Math.hypot(event.clientX - current.cx, event.clientY - current.cy);
      patch = { scale: clamp(round(current.start.scale * (distance / startDistance), 3), 0.05, 12) };
    } else {
      const startAngle = Math.atan2(current.y - current.cy, current.x - current.cx);
      const angle = Math.atan2(event.clientY - current.cy, event.clientX - current.cx);
      let rotation = current.start.rotation + ((angle - startAngle) * 180) / Math.PI;
      rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
      if (event.shiftKey) rotation = Math.round(rotation / 15) * 15;
      patch = { rotation: round(rotation) };
    }
    dispatch({ type: "transient", design: { ...base, elements: base.elements.map((el) => el.id === current.id ? { ...el, ...patch } as StampElement : el) } });
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const current = gesture.current;
    if (current?.kind === "pan" && !current.moved) setSelectedId(null);
    if (current?.kind === "pinch") { gesture.current = null; return; }
    finishGesture();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (modifier && key === "z") { event.preventDefault(); dispatch({ type: event.shiftKey ? "redo" : "undo" }); return; }
    if (modifier && key === "y") { event.preventDefault(); dispatch({ type: "redo" }); return; }
    if (event.key === "+" || event.key === "=") { event.preventDefault(); zoomCentered(1.2); return; }
    if (event.key === "-") { event.preventDefault(); zoomCentered(1 / 1.2); return; }
    if (event.key === "0") { event.preventDefault(); fitView(); return; }
    if (!selected) return;
    if (modifier && key === "d") { event.preventDefault(); duplicateElement(selected.id); return; }
    if (event.key === "Escape") { setSelectedId(null); return; }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); removeElement(selected.id); return; }
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const move = moves[event.key];
    if (move) { event.preventDefault(); patchElement(selected.id, { x: selected.x + move[0], y: selected.y + move[1] }, "nudge"); }
  }

  /* ---- models ---- */
  const gallery = useMemo(() => stampTemplatePresets.map((preset) => {
    const built = designFromPreset(preset, organizationName);
    return { preset, design: built, thumbnail: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderStampSvg(built, { pixelWidth: 240 }))}` };
  }), [organizationName]);
  const visibleModels = gallery.filter(({ preset }) => (filter === "all" || preset.shape === filter)
    && (!search.trim() || preset.name.toLocaleLowerCase("fr-FR").includes(search.trim().toLocaleLowerCase("fr-FR"))));

  function applyDesign(next: StampDesign, text: string) {
    commit(next); setSelectedId(null); info(text);
  }

  function changeFormat(formatId: string) {
    const format = stampCanvasFormats.find((item) => item.id === formatId);
    if (!format) return;
    const dx = (format.width - design.width) / 2;
    const dy = (format.height - design.height) / 2;
    commit({ ...design, width: format.width, height: format.height, elements: design.elements.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy })) });
  }

  /* ---- images ---- */
  async function onImageChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    const replaceId = replaceImageId.current;
    replaceImageId.current = null;
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { fail("Format non pris en charge. Utilisez une image PNG (fond transparent conseillé), JPEG ou WebP."); return; }
    if (file.size > 2 * 1024 * 1024) { fail("L’image doit peser 2 Mo maximum."); return; }
    try {
      const href = await readFileAsDataUrl(file);
      if (href.length > STAMP_MAX_IMAGE_DATA_URL_LENGTH) { fail("L’image doit peser 2 Mo maximum."); return; }
      const natural = await imageSize(href);
      if (!natural.width || !natural.height) throw new Error("image");
      const current = designRef.current;
      const maxSide = Math.min(current.width, current.height) * 0.36;
      const ratio = Math.min(maxSide / natural.width, maxSide / natural.height);
      const size = { width: Math.max(8, round(natural.width * ratio)), height: Math.max(8, round(natural.height * ratio)) };
      if (replaceId) { patchElement(replaceId, { href, ...size }); info("Image remplacée."); return; }
      addElement({
        id: createStampElementId(current.elements.map((el) => el.id)), type: "image", href, ...size, mono: false,
        x: current.width / 2, y: current.height / 2, rotation: 0, scale: 1, opacity: 1, hidden: false,
      });
    } catch { fail("Impossible de lire cette image."); }
  }

  function addQuickText(text: string) {
    const element = createStampElement(designRef.current, "text");
    if (element.type !== "text") return;
    addElement({ ...element, text, fontSize: fitFontSize(text, element.fontSize, designRef.current.width * 0.6) });
  }

  /* ---- exports ---- */
  async function run(label: string, task: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    try { await task(); } catch { fail("L’opération a échoué. Réessayez, ou exportez en SVG."); } finally { setBusy(null); }
  }
  const baseName = stampFileName(design.name);
  const exportPng = () => run("png", async () => {
    download(await rasterize(design, exportWidth), `${baseName}.png`);
    info(`PNG à fond transparent exporté (${exportWidth} × ${Math.round((exportWidth * design.height) / design.width)} px).`);
  });
  const exportSvg = () => run("svg", async () => {
    download(new Blob([renderStampSvg(design)], { type: "image/svg+xml;charset=utf-8" }), `${baseName}.svg`);
    info("Fichier vectoriel SVG exporté.");
  });
  const exportTemplate = () => run("template", async () => {
    download(new Blob([serializeStampDesign(design)], { type: "application/json" }), `${baseName}.pactstamp.json`);
    info("Modèle modifiable exporté. Réimportez-le plus tard pour continuer à le modifier.");
  });
  const saveToLibrary = () => run("save", async () => {
    let png = await rasterize(design, 2000);
    if (png.size > 5 * 1024 * 1024) png = await rasterize(design, 1200);
    const result = await onSaveToLibrary(new File([png], `${baseName}.png`, { type: "image/png" }), design.name, serializeStampDesign(design));
    if (result.error) fail(result.error); else info(result.success ?? "Tampon enregistré dans la bibliothèque.");
  });
  async function onTemplateChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { fail("Ce fichier de modèle est trop volumineux."); return; }
    const parsed = parseStampDesign(await file.text());
    if (!parsed.ok) { fail(parsed.error); return; }
    applyDesign(parsed.design, `Modèle « ${parsed.design.name} » importé.`);
  }

  /* ---- render ---- */
  const validDesign = stampDesignSchema.safeParse(design).success;
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "models", label: "Modèles" }, { id: "add", label: "Ajouter" }, { id: "element", label: "Élément" }, { id: "stamp", label: "Tampon" },
  ];
  const el = selected;
  const set = (patch: Record<string, unknown>, key?: string) => { if (el) patchElement(el.id, patch, key); };

  let elementPanel: ReactNode = <p className={styles.empty}>Touchez un élément du tampon, ou choisissez-le dans la liste des calques ci-dessous, pour le modifier.</p>;
  if (el) {
    elementPanel = <div className={styles.stack}>
      <p className={styles.panelTitle}>{elementLabel(el)}</p>
      {(el.type === "text") ? <label className={styles.field}><span>Texte (Entrée pour une nouvelle ligne)</span>
        <textarea rows={3} maxLength={160} value={el.text} onChange={(event) => set({ text: event.target.value }, "text")} /></label> : null}
      {(el.type === "arc") ? <label className={styles.field}><span>Texte courbé</span>
        <input maxLength={160} value={el.text} onChange={(event) => set({ text: event.target.value.replace(/\n/g, " ") }, "text")} /></label> : null}
      {(el.type === "text" || el.type === "arc") ? <>
        <label className={styles.field}><span>Police</span><select value={el.font} onChange={(event) => set({ font: event.target.value as StampFontKey })}>
          {(Object.keys(stampFonts) as StampFontKey[]).map((key) => <option key={key} value={key}>{stampFonts[key].label}</option>)}</select></label>
        <Range label="Taille du texte" value={el.fontSize} min={8} max={300} onChange={(value) => set({ fontSize: value }, "fontSize")} />
        <Range label="Espacement des lettres" value={el.letterSpacing} min={0} max={60} onChange={(value) => set({ letterSpacing: value }, "letterSpacing")} />
        <div className={styles.checks}>
          <Check label="Gras" checked={el.bold} onChange={(value) => set({ bold: value })} />
          <Check label="Italique" checked={el.italic} onChange={(value) => set({ italic: value })} />
          <Check label="Majuscules" checked={el.uppercase} onChange={(value) => set({ uppercase: value })} />
        </div>
      </> : null}
      {el.type === "arc" ? <>
        <Range label="Rayon de la courbe" value={el.radius} min={40} max={900} onChange={(value) => set({ radius: value }, "radius")} />
        <label className={styles.field}><span>Position sur le cercle</span><select value={el.side} onChange={(event) => set({ side: event.target.value })}>
          <option value="top">En haut (arc supérieur)</option><option value="bottom">En bas (arc inférieur)</option></select></label>
      </> : null}
      {el.type === "frame" ? <>
        <label className={styles.field}><span>Forme</span><select value={el.shape} onChange={(event) => set({ shape: event.target.value as StampFrameShape })}>
          {(Object.keys(stampFrameShapes) as StampFrameShape[]).map((key) => <option key={key} value={key}>{stampFrameShapes[key]}</option>)}</select></label>
        <Range label="Largeur" value={el.width} min={20} max={1600} onChange={(value) => set({ width: value }, "width")} />
        <Range label="Hauteur" value={el.height} min={20} max={1600} onChange={(value) => set({ height: value }, "height")} />
        <label className={styles.field}><span>Style du contour</span><select value={el.border} disabled={el.filled} onChange={(event) => set({ border: event.target.value as StampBorderStyle })}>
          {(Object.keys(stampBorderStyles) as StampBorderStyle[]).map((key) => <option key={key} value={key}>{stampBorderStyles[key]}</option>)}</select></label>
        <Range label="Épaisseur du contour" value={el.strokeWidth} min={1} max={60} onChange={(value) => set({ strokeWidth: value }, "strokeWidth")} />
        <Check label="Forme pleine (aplat d’encre)" checked={el.filled} onChange={(value) => set({ filled: value })} />
      </> : null}
      {el.type === "ornament" ? <>
        <label className={styles.field}><span>Ornement</span><select value={el.kind} onChange={(event) => set({ kind: event.target.value as StampOrnamentKind })}>
          {(Object.keys(stampOrnaments) as StampOrnamentKind[]).map((key) => <option key={key} value={key}>{stampOrnaments[key]}</option>)}</select></label>
        <Range label="Taille" value={el.size} min={10} max={1400} onChange={(value) => set({ size: value }, "size")} />
        <Range label="Épaisseur du trait" value={el.strokeWidth} min={1} max={40} onChange={(value) => set({ strokeWidth: value }, "strokeWidth")} />
      </> : null}
      {el.type === "image" ? <>
        <Range label="Largeur de l’image" value={el.width} min={10} max={1600} onChange={(value) => set({ width: value, height: round((value * el.height) / el.width) }, "width")} />
        <Check label="Imprimer dans la couleur d’encre (une seule couleur)" checked={el.mono} onChange={(value) => set({ mono: value })} />
        <button type="button" className={styles.ghost} onClick={() => { replaceImageId.current = el.id; imageInputRef.current?.click(); }}>Remplacer l’image…</button>
      </> : null}
      <Range label="Agrandissement" value={Math.round(el.scale * 100)} min={5} max={600} unit=" %" onChange={(value) => set({ scale: value / 100 }, "scale")} />
      <Range label="Rotation" value={el.rotation} min={-180} max={180} unit="°" onChange={(value) => set({ rotation: value }, "rotation")} />
      <Range label="Opacité" value={Math.round(el.opacity * 100)} min={5} max={100} unit=" %" onChange={(value) => set({ opacity: value / 100 }, "opacity")} />
      <div className={styles.pair}>
        <Num label="Position X" value={el.x} min={-design.width} max={design.width * 2} onChange={(value) => set({ x: value }, "x")} />
        <Num label="Position Y" value={el.y} min={-design.height} max={design.height * 2} onChange={(value) => set({ y: value }, "y")} />
      </div>
      <div className={styles.buttonRow}>
        <button type="button" className={styles.ghost} onClick={() => set({ x: design.width / 2 })}>Centrer ↔</button>
        <button type="button" className={styles.ghost} onClick={() => set({ y: design.height / 2 })}>Centrer ↕</button>
        <button type="button" className={styles.ghost} onClick={() => set({ rotation: 0, scale: 1 })}>Réinitialiser</button>
      </div>
      <div className={styles.colorRow}>
        <Check label="Couleur propre à cet élément" checked={el.color !== undefined} onChange={(value) => set({ color: value ? design.ink : undefined })} />
        {el.color !== undefined ? <input type="color" aria-label="Couleur de l’élément" value={el.color} onChange={(event) => set({ color: event.target.value }, "color")} /> : null}
      </div>
      <div className={styles.buttonRow}>
        <button type="button" className={styles.ghost} onClick={() => duplicateElement(el.id)}>Dupliquer</button>
        <button type="button" className={styles.danger} onClick={() => removeElement(el.id)}>Supprimer</button>
      </div>
    </div>;
  }

  return (
    <section className={styles.designer} aria-label="Atelier de création de tampons">
      <div className={styles.panel}>
        <div className={styles.tabs} role="tablist" aria-label="Outils de l’atelier">
          {tabs.map((item) => <button key={item.id} type="button" role="tab" id={`stamp-tab-${item.id}`} aria-selected={tab === item.id} aria-controls="stamp-tabpanel"
            className={tab === item.id ? styles.tabActive : styles.tab} onClick={() => setTab(item.id)}>{item.label}</button>)}
        </div>
        <div className={styles.panelBody} role="tabpanel" id="stamp-tabpanel" aria-labelledby={`stamp-tab-${tab}`}>
          {tab === "models" ? <div className={styles.stack}>
            <p className={styles.panelTitle}>{stampTemplatePresets.length} modèles prêts à personnaliser</p>
            <label className={styles.field}><span>Rechercher un modèle</span>
              <input type="search" value={search} placeholder="Ex. payé, confidentiel, comptabilité" onChange={(event) => setSearch(event.target.value)} /></label>
            <div className={styles.chips} role="group" aria-label="Filtrer par forme">
              {([["all", "Tous"], ["circle", "Ronds"], ["oval", "Ovales"], ["rectangle", "Rectangles"]] as const).map(([id, label]) =>
                <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? styles.chipActive : styles.chip} onClick={() => setFilter(id)}>{label}</button>)}
            </div>
            <div className={styles.gallery}>
              <button type="button" className={styles.model} onClick={() => applyDesign(createBlankStampDesign("Tampon sans nom", design.width, design.height), "Page vierge prête. Ajoutez vos éléments dans l’onglet Ajouter.")}>
                <span className={styles.blank} aria-hidden="true">+</span><span>Page vierge</span></button>
              {visibleModels.map(({ preset, design: model, thumbnail }) => <button key={preset.id} type="button" className={styles.model}
                onClick={() => applyDesign(model, `Modèle « ${preset.name} » appliqué. Tout est modifiable : textes, formes, couleurs, positions.`)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumbnail} alt="" loading="lazy" /><span>{preset.name}</span></button>)}
            </div>
            {!visibleModels.length ? <p className={styles.empty}>Aucun modèle ne correspond à cette recherche.</p> : null}
          </div> : null}

          {tab === "add" ? <div className={styles.stack}>
            <p className={styles.panelTitle}>Cadres</p>
            <div className={styles.grid3}>{(Object.keys(stampFrameShapes) as StampFrameShape[]).map((shape) =>
              <button key={shape} type="button" className={styles.ghost} onClick={() => addElement(createStampElement(design, "frame", shape))}>{stampFrameShapes[shape]}</button>)}</div>
            <p className={styles.panelTitle}>Textes</p>
            <div className={styles.grid3}>
              <button type="button" className={styles.ghost} onClick={() => addElement(createStampElement(design, "text"))}>Texte droit</button>
              <button type="button" className={styles.ghost} onClick={() => addElement(createStampElement(design, "arc", "top"))}>Courbé en haut</button>
              <button type="button" className={styles.ghost} onClick={() => addElement(createStampElement(design, "arc", "bottom"))}>Courbé en bas</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText(new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(new Date()).toLocaleUpperCase("fr-FR"))}>Date du jour</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText("N° RCCM : ")}>N° RCCM</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText("IFU : ")}>IFU</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText("Tél. : ")}>Téléphone</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText("N° ______")}>Numéro</button>
              <button type="button" className={styles.ghost} onClick={() => addQuickText("Signature")}>Signature</button>
            </div>
            <p className={styles.panelTitle}>Image ou logo</p>
            <button type="button" className={styles.ghost} onClick={() => { replaceImageId.current = null; imageInputRef.current?.click(); }}>Ajouter une image…</button>
            <p className={styles.hint}>PNG à fond transparent conseillé · JPEG et WebP acceptés · 2 Mo maximum. L’image reste sur votre appareil tant que vous n’enregistrez pas le tampon.</p>
            <p className={styles.panelTitle}>Ornements</p>
            <div className={styles.grid3}>{(Object.keys(stampOrnaments) as StampOrnamentKind[]).map((kind) =>
              <button key={kind} type="button" className={styles.ghost} onClick={() => addElement(createStampElement(design, "ornament", kind))}>{stampOrnaments[kind]}</button>)}</div>
          </div> : null}

          {tab === "element" ? elementPanel : null}

          {tab === "stamp" ? <div className={styles.stack}>
            <label className={styles.field}><span>Nom du tampon</span>
              <input value={design.name} maxLength={120} onChange={(event) => patchDesign({ name: event.target.value || " " }, "name")}
                onBlur={() => { if (!design.name.trim()) patchDesign({ name: "Tampon sans nom" }); }} /></label>
            <label className={styles.field}><span>Format</span>
              <select value={stampCanvasFormats.find((format) => format.width === design.width && format.height === design.height)?.id ?? "custom"} onChange={(event) => changeFormat(event.target.value)}>
                {stampCanvasFormats.map((format) => <option key={format.id} value={format.id}>{format.label}</option>)}
                {!stampCanvasFormats.some((format) => format.width === design.width && format.height === design.height) ? <option value="custom">Personnalisé ({design.width} × {design.height})</option> : null}
              </select></label>
            <div className={styles.field}><span>Couleur d’encre</span>
              <div className={styles.swatches}>
                {stampInkPalette.map((ink) => <button key={ink.hex} type="button" title={ink.name} aria-label={ink.name} aria-pressed={design.ink.toLowerCase() === ink.hex}
                  className={design.ink.toLowerCase() === ink.hex ? styles.swatchActive : styles.swatch} style={{ "--swatch": ink.hex } as CSSProperties} onClick={() => patchDesign({ ink: ink.hex })} />)}
                <input type="color" aria-label="Couleur d’encre personnalisée" value={design.ink} onChange={(event) => patchDesign({ ink: event.target.value }, "ink")} />
              </div></div>
            <Range label="Intensité de l’encre" value={Math.round(design.opacity * 100)} min={20} max={100} unit=" %" onChange={(value) => patchDesign({ opacity: value / 100 }, "opacity")} />
            <Range label="Effet tampon usé" value={Math.round(design.distress * 100)} min={0} max={100} unit=" %" onChange={(value) => patchDesign({ distress: value / 100 }, "distress")} />
            <Range label="Inclinaison du tampon" value={design.tilt} min={-45} max={45} unit="°" onChange={(value) => patchDesign({ tilt: value }, "tilt")} />
          </div> : null}
        </div>

        <div className={styles.layers}>
          <p className={styles.panelTitle}>Calques · {design.elements.length} / {STAMP_MAX_ELEMENTS}</p>
          {design.elements.length ? <ul>
            {[...design.elements].reverse().map((item) => <li key={item.id} className={item.id === selectedId ? styles.layerActive : styles.layer}>
              <button type="button" className={styles.layerName} aria-pressed={item.id === selectedId} onClick={() => { setSelectedId(item.id); setTab("element"); }}>{elementLabel(item)}</button>
              <button type="button" title={item.hidden ? "Afficher" : "Masquer"} aria-label={`${item.hidden ? "Afficher" : "Masquer"} ${elementLabel(item)}`} aria-pressed={item.hidden} onClick={() => patchElement(item.id, { hidden: !item.hidden })}>{item.hidden ? "○" : "●"}</button>
              <button type="button" title="Monter" aria-label={`Monter ${elementLabel(item)}`} onClick={() => moveLayer(item.id, 1)}>↑</button>
              <button type="button" title="Descendre" aria-label={`Descendre ${elementLabel(item)}`} onClick={() => moveLayer(item.id, -1)}>↓</button>
              <button type="button" title="Supprimer" aria-label={`Supprimer ${elementLabel(item)}`} onClick={() => removeElement(item.id)}>×</button>
            </li>)}
          </ul> : <p className={styles.empty}>Aucun élément. Choisissez un modèle ou ajoutez un cadre, un texte ou une image.</p>}
        </div>
      </div>

      <div className={styles.work}>
        <div className={styles.toolbar} role="toolbar" aria-label="Affichage et historique">
          <button type="button" onClick={() => dispatch({ type: "undo" })} disabled={!history.past.length}>↶ Annuler</button>
          <button type="button" onClick={() => dispatch({ type: "redo" })} disabled={!history.future.length}>↷ Rétablir</button>
          <span className={styles.spacer} />
          <button type="button" aria-label="Zoom arrière" onClick={() => zoomCentered(1 / 1.25)}>−</button>
          <output aria-label="Niveau de zoom" className={styles.zoomValue}>{Math.round(view.zoom * 100)} %</output>
          <button type="button" aria-label="Zoom avant" onClick={() => zoomCentered(1.25)}>+</button>
          <button type="button" onClick={fitView}>Ajuster</button>
          <button type="button" aria-pressed={showGuides} onClick={() => setShowGuides((value) => !value)}>Repères</button>
          <label className={styles.toolbarSelect}><span className="sr-only">Fond d’aperçu</span>
            <select aria-label="Fond d’aperçu" value={backdrop} onChange={(event) => setBackdrop(event.target.value as Backdrop)}>
              <option value="checker">Fond transparent</option><option value="white">Papier blanc</option><option value="paper">Papier ivoire</option></select></label>
        </div>

        <div ref={viewportRef} className={`${styles.viewport} ${styles[backdrop]}`} tabIndex={0} role="application"
          aria-label="Zone de dessin du tampon. Flèches pour déplacer l’élément sélectionné, Suppr pour le retirer, Ctrl+Z pour annuler, + et − pour zoomer."
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}>
          <div ref={stageRef} className={styles.stage} style={{ width: design.width, height: design.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
            {/* The markup comes from renderStampSvg, which escapes all text and only accepts base64 raster images. */}
            <div className={styles.svgHost} dangerouslySetInnerHTML={{ __html: svgMarkup }} />
            {showGuides || snap.v ? <i className={styles.guideV} data-active={snap.v} /> : null}
            {showGuides || snap.h ? <i className={styles.guideH} data-active={snap.h} /> : null}
            {showGuides ? <i className={styles.guideMargin} /> : null}
          </div>
          {selectionBox ? <div className={styles.selection} style={{ left: selectionBox.left - 4, top: selectionBox.top - 4, width: selectionBox.width + 8, height: selectionBox.height + 8 }}>
            <span className={styles.rotateHandle} data-handle="rotate" title="Faire pivoter" />
            <span className={styles.resizeHandle} data-handle="resize" title="Agrandir ou réduire" />
          </div> : null}
        </div>
        <p className={styles.hint}>Glissez un élément pour le déplacer · poignée ronde pour le faire pivoter · poignée carrée pour l’agrandir · molette ou pincement pour zoomer · glissez le fond pour vous déplacer.</p>

        {message ? <p className={message.tone === "error" ? styles.error : styles.message} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p> : null}

        <div className={styles.exports}>
          <label className={styles.field}><span>Taille du PNG</span>
            <select value={exportWidth} onChange={(event) => setExportWidth(Number(event.target.value))}>
              <option value={1000}>Standard · 1000 px</option><option value={2000}>Haute définition · 2000 px</option><option value={4000}>Impression · 4000 px</option></select></label>
          <button type="button" className={styles.primary} disabled={busy !== null || !validDesign} onClick={saveToLibrary}>{busy === "save" ? "Enregistrement…" : "Enregistrer dans ma bibliothèque"}</button>
          <button type="button" className={styles.secondary} disabled={busy !== null || !validDesign} onClick={exportPng}>{busy === "png" ? "Préparation…" : "Télécharger en PNG transparent"}</button>
          <button type="button" className={styles.secondary} disabled={busy !== null || !validDesign} onClick={exportSvg}>Télécharger en SVG</button>
          <button type="button" className={styles.secondary} disabled={busy !== null || !validDesign} onClick={exportTemplate}>Exporter le modèle modifiable</button>
          <button type="button" className={styles.secondary} disabled={busy !== null} onClick={() => templateInputRef.current?.click()}>Importer un modèle…</button>
        </div>
        <input ref={imageInputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onImageChosen} aria-label="Choisir une image pour le tampon" />
        <input ref={templateInputRef} type="file" accept=".json,application/json" hidden onChange={onTemplateChosen} aria-label="Choisir un modèle de tampon à importer" />
        <p className={styles.disclaimer}>Ce tampon est un élément graphique. Sa création ne constitue ni une certification institutionnelle, ni une signature électronique, ni une preuve d’authenticité.</p>
      </div>
    </section>
  );
}
