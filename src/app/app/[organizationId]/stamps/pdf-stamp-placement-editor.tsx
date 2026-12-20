"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import type { PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";
import { createPdfPreviewUrlAction } from "./actions";
import styles from "./stamp-studio.module.css";

type PdfChoice = { id: string; title: string; versionId: string; versionNumber: number; filename: string };
type StampChoice = { id: string; name: string; url: string; mimeType: string };
type Placement = { id: string; stampId: string; pageNumber: number; x: number; y: number; width: number; height: number; rotation: number };
type Gesture = { mode: "move" | "resize"; placementId: string; pointerId: number; startX: number; startY: number; initial: Placement };

const initialBox = { x: 0.72, y: 0.74, width: 0.2, height: 0.14 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function PdfStampPlacementEditor({
  organizationId,
  documents,
  stamps,
}: {
  organizationId: string;
  documents: PdfChoice[];
  stamps: StampChoice[];
}) {
  const [documentVersion, setDocumentVersion] = useState("");
  const [stampId, setStampId] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selectedPlacementId, setSelectedPlacementId] = useState("");
  const [undoStack, setUndoStack] = useState<Placement[][]>([]);
  const [redoStack, setRedoStack] = useState<Placement[][]>([]);
  const [keepProportions, setKeepProportions] = useState(true);
  const [pageWidth, setPageWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(760);
  const gestureRef = useRef<Gesture | null>(null);

  const pngStamps = stamps.filter((stamp) => stamp.mimeType === "image/png");
  const selectedDocument = documents.find((document) => `${document.id}:${document.versionId}` === documentVersion);
  const selectedPlacement = placements.find((item) => item.id === selectedPlacementId) ?? null;

  function pushHistory() {
    setUndoStack((current) => [...current.slice(-39), placements]);
    setRedoStack([]);
  }

  function commitPlacements(next: Placement[]) {
    pushHistory();
    setPlacements(next);
  }

  function undo() {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((current) => [...current, placements]);
    setPlacements(previous);
    setUndoStack((current) => current.slice(0, -1));
    if (!previous.some((item) => item.id === selectedPlacementId)) {
      setSelectedPlacementId(previous[0]?.id ?? "");
    }
  }

  function redo() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((current) => [...current, placements]);
    setPlacements(next);
    setRedoStack((current) => current.slice(0, -1));
  }

  useEffect(() => {
    if (!documentVersion) {
      setPreviewUrl("");
      setPageCount(0);
      setPageNumber(1);
      setError("");
      setPlacements([]);
      setSelectedPlacementId("");
      setUndoStack([]);
      setRedoStack([]);
      return;
    }
    const document = documents.find((item) => `${item.id}:${item.versionId}` === documentVersion);
    if (!document) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPreviewUrl("");
    setPageNumber(1);
    setPlacements([]);
    setSelectedPlacementId("");
    setUndoStack([]);
    setRedoStack([]);
    void createPdfPreviewUrlAction(organizationId, document.id, document.versionId).then((result) => {
      if (cancelled) return;
      if (result.error || !result.url) {
        setError(result.error ?? "Aperçu PDF indisponible.");
        setLoading(false);
        return;
      }
      setPreviewUrl(result.url);
    }).catch(() => {
      if (!cancelled) {
        setError("Impossible de charger le PDF privé.");
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [documentVersion, documents, organizationId]);

  useEffect(() => {
    if (!previewUrl) return;
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | undefined;
    let renderTask: RenderTask | undefined;
    setLoading(true);
    void (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        loadingTask = pdfjs.getDocument({ url: previewUrl });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        setPageCount(pdf.numPages);
        const safePage = clamp(pageNumber, 1, pdf.numPages);
        if (safePage !== pageNumber) setPageNumber(safePage);
        const page = await pdf.getPage(safePage);
        const baseViewport = page.getViewport({ scale: 1 });
        const availableWidth = Math.max(280, Math.min(containerWidth, 900)) * zoom;
        const scale = availableWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context || cancelled) return;
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        setPageWidth(viewport.width);
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
        if (!cancelled) setLoading(false);
      } catch {
        if (!cancelled) {
          setError("Le rendu de cette page PDF a échoué. Vérifiez que le fichier n’est pas endommagé.");
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      void loadingTask?.destroy();
    };
  }, [previewUrl, pageNumber, containerWidth, zoom]);

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) setContainerWidth(Math.floor(width - 36));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const updateGesture = useCallback((event: PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    const page = pageRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId || !page) return;
    const bounds = page.getBoundingClientRect();
    const dx = (event.clientX - gesture.startX) / bounds.width;
    const dy = (event.clientY - gesture.startY) / bounds.height;
    setPlacements((current) => current.map((item) => {
      if (item.id !== gesture.placementId) return item;
      if (gesture.mode === "move") {
        return {
          ...gesture.initial,
          x: clamp(gesture.initial.x + dx, 0, 1 - gesture.initial.width),
          y: clamp(gesture.initial.y + dy, 0, 1 - gesture.initial.height),
        };
      }
      const nextWidth = clamp(gesture.initial.width + dx, 0.04, 1 - gesture.initial.x);
      const nextHeight = keepProportions
        ? clamp(nextWidth * (gesture.initial.height / gesture.initial.width), 0.04, 1 - gesture.initial.y)
        : clamp(gesture.initial.height + dy, 0.04, 1 - gesture.initial.y);
      return { ...gesture.initial, width: nextWidth, height: nextHeight };
    }));
  }, [keepProportions]);

  function startGesture(event: PointerEvent<HTMLElement>, mode: Gesture["mode"], placement: Placement) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    pushHistory();
    gestureRef.current = {
      mode,
      placementId: placement.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initial: placement,
    };
    setSelectedPlacementId(placement.id);
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLDivElement>, placement: Placement) {
    const step = event.shiftKey ? 0.05 : 0.01;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const next = placements.map((item) => item.id === placement.id ? {
        ...item,
        x: clamp(item.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0), 0, 1 - item.width),
        y: clamp(item.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0), 0, 1 - item.height),
      } : item);
      commitPlacements(next);
    }
  }

  function endGesture(event: PointerEvent<HTMLElement>) {
    if (gestureRef.current?.pointerId === event.pointerId) gestureRef.current = null;
  }

  function addPlacement() {
    if (!stampId) return;
    const item: Placement = {
      id: crypto.randomUUID(), stampId, pageNumber, ...initialBox, rotation: 0,
    };
    commitPlacements([...placements, item]);
    setSelectedPlacementId(item.id);
  }

  function removePlacement(id: string) {
    commitPlacements(placements.filter((item) => item.id !== id));
    if (selectedPlacementId === id) setSelectedPlacementId(placements.find((item) => item.id !== id)?.id ?? "");
  }

  function duplicatePlacement(item: Placement) {
    const copy: Placement = {
      ...item, id: crypto.randomUUID(),
      x: clamp(item.x + 0.025, 0, 1 - item.width),
      y: clamp(item.y + 0.025, 0, 1 - item.height),
    };
    commitPlacements([...placements, copy]);
    setSelectedPlacementId(copy.id);
  }

  function patchPlacement(patch: Partial<Placement>) {
    if (!selectedPlacement) return;
    const next = placements.map((item) => item.id === selectedPlacement.id ? { ...item, ...patch } : item);
    commitPlacements(next);
    if (typeof patch.pageNumber === "number") setPageNumber(patch.pageNumber);
  }

  function patchDimension(dimension: "width" | "height", value: number) {
    if (!selectedPlacement) return;
    const nextValue = clamp(value / 100, 0.04, 1);
    let patch: Partial<Placement> = { [dimension]: nextValue };
    if (keepProportions) {
      const ratio = selectedPlacement.width / selectedPlacement.height;
      patch = dimension === "width"
        ? { width: nextValue, height: clamp(nextValue / ratio, 0.04, 1) }
        : { height: nextValue, width: clamp(nextValue * ratio, 0.04, 1) };
    }
    const width = patch.width ?? selectedPlacement.width;
    const height = patch.height ?? selectedPlacement.height;
    patch.x = Math.min(selectedPlacement.x, 1 - width);
    patch.y = Math.min(selectedPlacement.y, 1 - height);
    patchPlacement(patch);
  }

  const documentValue = selectedDocument ? `${selectedDocument.id}:${selectedDocument.versionId}` : "";

  return (
    <div className={styles.pdfEditor}>
      <input type="hidden" name="documentVersion" value={documentValue} />
      <input type="hidden" name="placements" value={JSON.stringify(placements)} />

      <div className={styles.pdfEditorControls}>
        <label className={styles.field}>Document PDF
          <select required value={documentVersion} onChange={(event) => setDocumentVersion(event.target.value)}>
            <option value="">Choisir un document PDF…</option>
            {documents.map((document) => <option key={document.id} value={`${document.id}:${document.versionId}`}>{document.title} · v{document.versionNumber} · {document.filename}</option>)}
          </select>
        </label>
        <label className={styles.field}>Cachet à ajouter
          <select value={stampId} onChange={(event) => setStampId(event.target.value)}>
            <option value="">Choisir un cachet PNG…</option>
            {pngStamps.map((stamp) => <option key={stamp.id} value={stamp.id}>{stamp.name}</option>)}
          </select>
        </label>
        <button type="button" className={styles.secondaryButton} onClick={addPlacement} disabled={!stampId || !pageCount || placements.length >= 30}>Ajouter ce cachet à la page</button>
      </div>
      {!pngStamps.length ? <p className={styles.pdfHint}>Aucun cachet PNG disponible. Créez un cachet dans l’atelier puis enregistrez-le dans la bibliothèque pour l’utiliser sur un PDF.</p> : null}

      <div className={styles.pdfToolbar}>
        <div>
          <strong>{selectedDocument?.title ?? "Aucun document sélectionné"}</strong>
          <span>{pageCount ? `Page ${pageNumber} sur ${pageCount} · ${placements.length}/30 cachets` : "Aperçu PDF sécurisé"}</span>
        </div>
        <div className={styles.pdfPageControls}>
          <button type="button" disabled={!pageCount || pageNumber <= 1 || loading} onClick={() => setPageNumber((value) => Math.max(1, value - 1))}>Précédente</button>
          <button type="button" disabled={!pageCount || pageNumber >= pageCount || loading} onClick={() => setPageNumber((value) => Math.min(pageCount, value + 1))}>Suivante</button>
          <button type="button" disabled={!pageCount || zoom <= 0.5} onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.1).toFixed(2))))} aria-label="Réduire le zoom">−</button>
          <button type="button" disabled={!pageCount || zoom >= 2.5} onClick={() => setZoom((value) => Math.min(2.5, Number((value + 0.1).toFixed(2))))} aria-label="Augmenter le zoom">+</button>
          <button type="button" disabled={!pageCount || zoom === 1} onClick={() => setZoom(1)}>{Math.round(zoom * 100)} %</button>
        </div>
      </div>

      {error ? <p className={styles.message} role="alert">{error}</p> : null}
      <div className={styles.pdfViewport} ref={frameRef}>
        {previewUrl ? (
          <div
            ref={pageRef}
            className={styles.pdfPage}
            style={{ width: pageWidth || "100%" }}
            onPointerMove={updateGesture}
            onPointerUp={endGesture}
            onPointerCancel={endGesture}
          >
            <canvas ref={canvasRef} aria-label={`Page PDF ${pageNumber}`} />
            {placements.filter((item) => item.pageNumber === pageNumber).map((item) => {
              const stamp = pngStamps.find((candidate) => candidate.id === item.stampId);
              if (!stamp) return null;
              return <div
                key={item.id}
                className={`${styles.stampOverlay} ${selectedPlacementId === item.id ? styles.placementSelected : ""}`}
                style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.width * 100}%`, height: `${item.height * 100}%`, transform: `rotate(${item.rotation}deg)` }}
                onPointerDown={(event) => startGesture(event, "move", item)}
                role="group"
                tabIndex={0}
                onFocus={() => setSelectedPlacementId(item.id)}
                onKeyDown={(event) => moveWithKeyboard(event, item)}
                aria-label={`Cachet ${stamp.name}, page ${item.pageNumber}. Utilisez les flèches pour déplacer, Maj plus flèche pour un déplacement plus grand.`}
              >
                <img src={stamp.url} alt={stamp.name} draggable={false} />
                <span className={styles.dragHint}>{stamp.name}</span>
                <button type="button" className={styles.resizeHandle} aria-label={`Redimensionner ${stamp.name}`} onPointerDown={(event) => startGesture(event, "resize", item)} />
              </div>;
            })}
          </div>
        ) : (
          <div className={styles.pdfEmpty}>
            <span aria-hidden="true">PDF</span>
            <strong>Choisissez un document et un cachet</strong>
            <p>Le PDF reste dans le coffre privé. Son aperçu utilise un lien temporaire réservé aux responsables autorisés.</p>
          </div>
        )}
        {loading ? <div className={styles.pdfLoading} role="status">Chargement de l’aperçu…</div> : null}
      </div>

      <section className={styles.placementTools} aria-label="Gestion des placements de cachets">
        <div className={styles.placementActions}>
          <strong>Placements du document</strong>
          <div>
            <button type="button" className={styles.secondaryButton} onClick={undo} disabled={!undoStack.length}>Annuler</button>
            <button type="button" className={styles.secondaryButton} onClick={redo} disabled={!redoStack.length}>Rétablir</button>
          </div>
        </div>
        {placements.length ? <div className={styles.placementList}>
          {placements.map((item, index) => {
            const stamp = pngStamps.find((candidate) => candidate.id === item.stampId);
            return <div key={item.id} className={`${styles.placementRow} ${selectedPlacementId === item.id ? styles.placementRowSelected : ""}`}>
              <button type="button" onClick={() => { setSelectedPlacementId(item.id); setPageNumber(item.pageNumber); }} aria-pressed={selectedPlacementId === item.id}>
                <strong>{index + 1}. {stamp?.name ?? "Cachet"}</strong><span>Page {item.pageNumber} · Rotation {item.rotation}°</span>
              </button>
              <button type="button" className={styles.secondaryButton} onClick={() => duplicatePlacement(item)}>Dupliquer</button>
              <button type="button" className={styles.secondaryButton} onClick={() => removePlacement(item.id)}>Retirer</button>
            </div>;
          })}
        </div> : <p className={styles.pdfHint}>Aucun cachet placé. Sélectionnez un cachet puis ajoutez-le à la page affichée. Vous pouvez placer jusqu’à 30 cachets dans ce traitement.</p>}

        {selectedPlacement ? <div className={styles.placementNumeric}>
          <label>Page
            <input type="number" min="1" max={pageCount || 1000} value={selectedPlacement.pageNumber} onChange={(event) => patchPlacement({ pageNumber: clamp(Number(event.target.value) || 1, 1, pageCount || 1000) })}/>
          </label>
          <label>X (%)
            <input type="number" min="0" max="100" step="0.1" value={(selectedPlacement.x * 100).toFixed(1)} onChange={(event) => patchPlacement({ x: clamp((Number(event.target.value) || 0) / 100, 0, 1 - selectedPlacement.width) })}/>
          </label>
          <label>Y (%)
            <input type="number" min="0" max="100" step="0.1" value={(selectedPlacement.y * 100).toFixed(1)} onChange={(event) => patchPlacement({ y: clamp((Number(event.target.value) || 0) / 100, 0, 1 - selectedPlacement.height) })}/>
          </label>
          <label>Largeur (%)
            <input type="number" min="4" max="100" step="0.1" value={(selectedPlacement.width * 100).toFixed(1)} onChange={(event) => patchDimension("width", Number(event.target.value) || 4)}/>
          </label>
          <label>Hauteur (%)
            <input type="number" min="4" max="100" step="0.1" value={(selectedPlacement.height * 100).toFixed(1)} onChange={(event) => patchDimension("height", Number(event.target.value) || 4)}/>
          </label>
          <label>Rotation (°)
            <input type="number" min="0" max="359" step="1" value={selectedPlacement.rotation} onChange={(event) => patchPlacement({ rotation: clamp(Math.round(Number(event.target.value) || 0), 0, 359) })}/>
          </label>
          <label className={styles.proportionToggle}>
            <input type="checkbox" checked={keepProportions} onChange={(event) => setKeepProportions(event.target.checked)}/>
            Conserver les proportions
          </label>
        </div> : null}
      </section>
      <p className={styles.pdfHint}>Les coordonnées sont normalisées depuis le coin supérieur gauche de chaque page affichée. Chaque cachet conserve sa page, sa taille et sa rotation. Le traitement final relit et vérifie le PDF source avant de produire une nouvelle version.</p>
    </div>
  );
}
