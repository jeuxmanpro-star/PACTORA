"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import type { PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist";
import { createPdfPreviewUrlAction } from "./actions";
import styles from "./stamp-studio.module.css";

type PdfChoice = { id: string; title: string; versionId: string; versionNumber: number; filename: string };
type StampChoice = { id: string; name: string; url: string; mimeType: string };
type Placement = { x: number; y: number; width: number; height: number };
type Gesture = { mode: "move" | "resize"; pointerId: number; startX: number; startY: number; initial: Placement };

const initialPlacement: Placement = { x: 0.72, y: 0.74, width: 0.2, height: 0.14 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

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
  const [placement, setPlacement] = useState<Placement>(initialPlacement);
  const [pageWidth, setPageWidth] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(760);
  const gestureRef = useRef<Gesture | null>(null);

  const pngStamps = stamps.filter((stamp) => stamp.mimeType === "image/png");
  const selectedStamp = pngStamps.find((stamp) => stamp.id === stampId);
  const selectedDocument = documents.find((document) => `${document.id}:${document.versionId}` === documentVersion);

  useEffect(() => {
    if (!documentVersion) {
      setPreviewUrl("");
      setPageCount(0);
      setPageNumber(1);
      setError("");
      return;
    }
    const document = documents.find((item) => `${item.id}:${item.versionId}` === documentVersion);
    if (!document) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPreviewUrl("");
    setPageNumber(1);
    setPlacement(initialPlacement);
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
        const availableWidth = Math.max(280, Math.min(containerWidth, 900));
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
  }, [previewUrl, pageNumber, containerWidth]);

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
    if (gesture.mode === "move") {
      setPlacement({
        ...gesture.initial,
        x: clamp(gesture.initial.x + dx, 0, 1 - gesture.initial.width),
        y: clamp(gesture.initial.y + dy, 0, 1 - gesture.initial.height),
      });
    } else {
      const nextWidth = clamp(gesture.initial.width + dx, 0.06, 1 - gesture.initial.x);
      const aspect = gesture.initial.height / gesture.initial.width;
      const nextHeight = clamp(nextWidth * aspect, 0.06, 1 - gesture.initial.y);
      setPlacement({ ...gesture.initial, width: nextWidth, height: nextHeight });
    }
  }, []);

  function startGesture(event: PointerEvent<HTMLElement>, mode: Gesture["mode"]) {
    if (!selectedStamp) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initial: placement,
    };
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.05 : 0.01;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      setPlacement((current) => ({
        ...current,
        x: clamp(current.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0), 0, 1 - current.width),
        y: clamp(current.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0), 0, 1 - current.height),
      }));
    }
  }

  function endGesture(event: PointerEvent<HTMLElement>) {
    if (gestureRef.current?.pointerId === event.pointerId) gestureRef.current = null;
  }

  const documentValue = selectedDocument ? `${selectedDocument.id}:${selectedDocument.versionId}` : "";

  return (
    <div className={styles.pdfEditor}>
      <input type="hidden" name="documentVersion" value={documentValue} />
      <input type="hidden" name="stampId" value={stampId} />
      <input type="hidden" name="pageNumber" value={pageNumber} />
      <input type="hidden" name="x" value={placement.x.toFixed(5)} />
      <input type="hidden" name="y" value={placement.y.toFixed(5)} />
      <input type="hidden" name="width" value={placement.width.toFixed(5)} />
      <input type="hidden" name="height" value={placement.height.toFixed(5)} />

      <div className={styles.pdfEditorControls}>
        <label className={styles.field}>Document PDF
          <select required value={documentVersion} onChange={(event) => setDocumentVersion(event.target.value)}>
            <option value="">Choisir un document PDF…</option>
            {documents.map((document) => <option key={document.id} value={`${document.id}:${document.versionId}`}>{document.title} · v{document.versionNumber} · {document.filename}</option>)}
          </select>
        </label>
        <label className={styles.field}>Cachet à apposer
          <select required value={stampId} onChange={(event) => setStampId(event.target.value)}>
            <option value="">Choisir un cachet PNG…</option>
            {pngStamps.map((stamp) => <option key={stamp.id} value={stamp.id}>{stamp.name}</option>)}
          </select>
        </label>
      </div>
      {!pngStamps.length ? <p className={styles.pdfHint}>Aucun cachet PNG disponible. Créez un cachet dans l’atelier puis enregistrez-le dans la bibliothèque pour l’utiliser sur un PDF.</p> : null}

      <div className={styles.pdfToolbar}>
        <div>
          <strong>{selectedDocument?.title ?? "Aucun document sélectionné"}</strong>
          <span>{pageCount ? `Page ${pageNumber} sur ${pageCount}` : "Aperçu PDF sécurisé"}</span>
        </div>
        <div className={styles.pdfPageControls}>
          <button type="button" disabled={!pageCount || pageNumber <= 1 || loading} onClick={() => setPageNumber((value) => Math.max(1, value - 1))}>Précédente</button>
          <button type="button" disabled={!pageCount || pageNumber >= pageCount || loading} onClick={() => setPageNumber((value) => Math.min(pageCount, value + 1))}>Suivante</button>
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
            {selectedStamp ? (
              <div
                className={styles.stampOverlay}
                style={{ left: `${placement.x * 100}%`, top: `${placement.y * 100}%`, width: `${placement.width * 100}%`, height: `${placement.height * 100}%` }}
                onPointerDown={(event) => startGesture(event, "move")}
                role="group"
                tabIndex={0}
                onKeyDown={moveWithKeyboard}
                aria-label="Cachet déplaçable. Utilisez les flèches pour déplacer le cachet, Maj plus flèche pour un déplacement plus grand."
              >
                <img src={selectedStamp.url} alt={selectedStamp.name} draggable={false} />
                <span className={styles.dragHint}>Déplacer</span>
                <button
                  type="button"
                  className={styles.resizeHandle}
                  aria-label="Redimensionner le cachet"
                  onPointerDown={(event) => startGesture(event, "resize")}
                />
              </div>
            ) : null}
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
      <p className={styles.pdfHint}>Faites glisser le cachet pour le positionner. Utilisez sa poignée en bas à droite pour le redimensionner. Les valeurs sont calculées automatiquement depuis le coin supérieur gauche de la page affichée.</p>
      <div className={styles.placementReadout}>
        <span>Position X : {(placement.x * 100).toFixed(1)} %</span>
        <span>Position Y : {(placement.y * 100).toFixed(1)} %</span>
        <span>Largeur : {(placement.width * 100).toFixed(1)} %</span>
        <span>Hauteur : {(placement.height * 100).toFixed(1)} %</span>
      </div>
    </div>
  );
}
