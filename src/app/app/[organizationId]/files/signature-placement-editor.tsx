"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/types/src/display/api";
import { saveSignaturePlacementsAction, type SaveSignaturePlacementsState } from "./signature-placement-actions";

type SignerOption = { id: string; display_name: string; email: string };
type AssetOption = {
  id: string;
  asset_type: "signature" | "stamp";
  label: string;
  signedUrl: string | null;
};
type Placement = {
  id: string;
  signerId: string;
  assetId: string;
  kind: "signature" | "stamp";
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDegrees: number;
  required: boolean;
};
type PageInfo = { pageNumber: number; width: number; height: number; rotation: 0 | 90 | 180 | 270 };
type DragState = {
  id: string;
  mode: "move" | "resize";
  pointerX: number;
  pointerY: number;
  rect: Pick<Placement, "x" | "y" | "width" | "height">;
};

const initialState: SaveSignaturePlacementsState = {};

function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  const value = ((rotation % 360) + 360) % 360;
  if (value !== 0 && value !== 90 && value !== 180 && value !== 270) {
    throw new Error("Rotation de page PDF non prise en charge.");
  }
  return value;
}

export function SignaturePlacementEditor({
  organizationId,
  documentId,
  requestId,
  sourceUrl,
  signers,
  assets,
  initialPlacements,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
  sourceUrl: string;
  signers: SignerOption[];
  assets: AssetOption[];
  initialPlacements: Placement[];
}) {
  const [state, formAction, pending] = useActionState(saveSignaturePlacementsAction, initialState);
  const [placements, setPlacements] = useState<Placement[]>(initialPlacements);
  const [selectedSignerId, setSelectedSignerId] = useState(signers[0]?.id ?? "");
  const [selectedAssetId, setSelectedAssetId] = useState(assets.find((asset) => asset.asset_type === "signature")?.id ?? assets[0]?.id ?? "");
  const [selectedPlacementId, setSelectedPlacementId] = useState(initialPlacements[0]?.id ?? "");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const selectedPlacement = placements.find((placement) => placement.id === selectedPlacementId) ?? null;
  const selectedAsset = assets.find((asset) => asset.id === selectedAssetId) ?? null;
  const visiblePlacements = placements.filter((placement) => placement.pageNumber === pageNumber);
  const payload = JSON.stringify(placements.map((placement) => ({
    signerId: placement.signerId,
    assetId: placement.assetId,
    kind: placement.kind,
    pageNumber: placement.pageNumber,
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    rotationDegrees: placement.rotationDegrees,
    required: placement.required,
  })));

  const readyToSave = useMemo(() => signers.length > 0
    && signers.every((signer) => placements.some((placement) =>
      placement.signerId === signer.id && placement.kind === "signature" && placement.required,
    )), [placements, signers]);

  useEffect(() => {
    let cancelled = false;
    let loadedDocument: PDFDocumentProxy | null = null;

    async function loadPdf() {
      setLoading(true);
      setLoadError("");
      try {
        const response = await fetch(sourceUrl, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("Le PDF source n'est pas accessible.");
        const bytes = new Uint8Array(await response.arrayBuffer());
        // pdfjs-dist exposes this runtime ESM entry without a matching declaration file.
        // @ts-expect-error The package runtime entry is present and its public API is typed below.
        const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const documentProxy: PDFDocumentProxy = await pdfjs.getDocument({ data: bytes }).promise;
        loadedDocument = documentProxy;
        if (cancelled) {
          await documentProxy.destroy();
          return;
        }
        pdfRef.current = documentProxy;
        setPageCount(documentProxy.numPages);
        setLoading(false);
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Impossible de lire le PDF.");
          setLoading(false);
        }
      }
    }

    void loadPdf();
    return () => {
      cancelled = true;
      pdfRef.current = null;
      if (loadedDocument) void loadedDocument.destroy();
    };
  }, [sourceUrl]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy["render"]> | null = null;

    async function renderPage() {
      const pdf = pdfRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas) return;
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const rawRotation = normalizeRotation(page.rotate);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(1.4, 920 / baseViewport.width);
        const viewport = page.getViewport({ scale });
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Le navigateur ne peut pas afficher cette page PDF.");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        setViewportSize({ width: viewport.width, height: viewport.height });
        setPageInfo({
          pageNumber,
          width: page.view[2] - page.view[0],
          height: page.view[3] - page.view[1],
          rotation: rawRotation,
        });
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Impossible de rendre cette page.");
      }
    }

    void renderPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, loading]);

  function addPlacement(event: MouseEvent<HTMLCanvasElement>) {
    if (!selectedSignerId || !selectedAsset || !pageInfo) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const width = selectedAsset.asset_type === "stamp" ? 0.18 : 0.30;
    const height = selectedAsset.asset_type === "stamp" ? 0.18 : 0.09;
    const x = Math.max(0, Math.min(1 - width, (event.clientX - bounds.left) / bounds.width - width / 2));
    const y = Math.max(0, Math.min(1 - height, (event.clientY - bounds.top) / bounds.height - height / 2));
    const placement: Placement = {
      id: crypto.randomUUID(),
      signerId: selectedSignerId,
      assetId: selectedAsset.id,
      kind: selectedAsset.asset_type,
      pageNumber,
      x,
      y,
      width,
      height,
      rotationDegrees: 0,
      required: selectedAsset.asset_type === "signature",
    };
    setPlacements((current) => [...current, placement]);
    setSelectedPlacementId(placement.id);
  }

  function startDrag<T extends HTMLElement>(event: PointerEvent<T>, placement: Placement, mode: "move" | "resize") {
    event.preventDefault();
    event.stopPropagation();
    setSelectedPlacementId(placement.id);
    stageRef.current?.setPointerCapture(event.pointerId);
    setDrag({
      id: placement.id,
      mode,
      pointerX: event.clientX,
      pointerY: event.clientY,
      rect: { x: placement.x, y: placement.y, width: placement.width, height: placement.height },
    });
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag || !viewportSize.width || !viewportSize.height) return;
    const dx = (event.clientX - drag.pointerX) / viewportSize.width;
    const dy = (event.clientY - drag.pointerY) / viewportSize.height;
    setPlacements((current) => current.map((placement) => {
      if (placement.id !== drag.id) return placement;
      if (drag.mode === "move") {
        return {
          ...placement,
          x: Math.max(0, Math.min(1 - placement.width, drag.rect.x + dx)),
          y: Math.max(0, Math.min(1 - placement.height, drag.rect.y + dy)),
        };
      }
      return {
        ...placement,
        width: Math.max(0.04, Math.min(1 - placement.x, drag.rect.width + dx)),
        height: Math.max(0.04, Math.min(1 - placement.y, drag.rect.height + dy)),
      };
    }));
  }

  function updateSelected<K extends keyof Placement>(key: K, value: Placement[K]) {
    if (!selectedPlacement) return;
    setPlacements((current) => current.map((placement) =>
      placement.id === selectedPlacement.id ? { ...placement, [key]: value } : placement,
    ));
  }

  function removeSelected() {
    if (!selectedPlacement) return;
    setPlacements((current) => current.filter((placement) => placement.id !== selectedPlacement.id));
    setSelectedPlacementId("");
  }

  return (
    <section className="signature-placement-editor">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">ÉDITEUR VISUEL PDF</p><h2>Positionner signatures et tampons</h2></div>
        <span>{placements.length}/100</span>
      </div>

      <div className="signature-placement-toolbar">
        <label>Signataire
          <select value={selectedSignerId} onChange={(event) => setSelectedSignerId(event.target.value)}>
            {signers.map((signer) => <option key={signer.id} value={signer.id}>{signer.display_name} · {signer.email}</option>)}
          </select>
        </label>
        <label>Actif graphique
          <select value={selectedAssetId} onChange={(event) => setSelectedAssetId(event.target.value)}>
            {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.asset_type === "stamp" ? "Tampon" : "Signature"} · {asset.label}</option>)}
          </select>
        </label>
        <label>Page
          <select value={pageNumber} onChange={(event) => setPageNumber(Number(event.target.value))}>
            {Array.from({ length: pageCount }, (_, index) => <option key={index + 1} value={index + 1}>Page {index + 1}</option>)}
          </select>
        </label>
      </div>

      {loading ? <div className="workspace-empty"><p>Chargement du PDF sécurisé…</p></div> : null}
      {loadError ? <p className="auth-error" role="alert">{loadError}</p> : null}
      {!loading && !loadError ? (
        <div className="signature-placement-stage-scroll">
          <div
            className="signature-placement-stage"
            ref={stageRef}
            style={{ width: viewportSize.width, height: viewportSize.height }}
            onPointerMove={moveDrag}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
          >
            <canvas ref={canvasRef} onClick={addPlacement} className="signature-placement-pdf-canvas" />
            {visiblePlacements.map((placement) => {
              const asset = assets.find((candidate) => candidate.id === placement.assetId);
              const selected = placement.id === selectedPlacementId;
              return (
                <div
                  key={placement.id}
                  className={selected ? "signature-placement-box is-selected" : "signature-placement-box"}
                  style={{
                    left: `${placement.x * 100}%`,
                    top: `${placement.y * 100}%`,
                    width: `${placement.width * 100}%`,
                    height: `${placement.height * 100}%`,
                    transform: `rotate(${placement.rotationDegrees}deg)`,
                    transformOrigin: "center center",
                  }}
                  onPointerDown={(event) => startDrag(event, placement, "move")}
                >
                  {asset?.signedUrl ? <img src={asset.signedUrl} alt="" draggable={false} style={{ transform: `rotate(${placement.rotationDegrees}deg)` }} /> : <span>{placement.kind === "stamp" ? "TAMPON" : "SIGNATURE"}</span>}
                  <small>{signers.find((signer) => signer.id === placement.signerId)?.display_name ?? "Signataire"}</small>
                  <button
                    type="button"
                    aria-label="Redimensionner le placement"
                    className="signature-placement-resize"
                    onPointerDown={(event) => startDrag(event, placement, "resize")}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="signature-placement-navigation">
        <button type="button" className="quiet-button" disabled={pageNumber <= 1} onClick={() => setPageNumber((value) => Math.max(1, value - 1))}>← Page précédente</button>
        <span>{pageCount ? `Page ${pageNumber} / ${pageCount}` : "—"}</span>
        <button type="button" className="quiet-button" disabled={pageNumber >= pageCount} onClick={() => setPageNumber((value) => Math.min(pageCount, value + 1))}>Page suivante →</button>
      </div>

      {selectedPlacement ? (
        <div className="signature-placement-properties">
          <div className="workspace-section-heading"><div><p className="eyebrow">ÉLÉMENT SÉLECTIONNÉ</p><h3>{selectedPlacement.kind === "stamp" ? "Tampon" : "Signature"}</h3></div><button type="button" className="quiet-button" onClick={removeSelected}>Supprimer</button></div>
          <label>Signataire
            <select value={selectedPlacement.signerId} onChange={(event) => updateSelected("signerId", event.target.value)}>
              {signers.map((signer) => <option key={signer.id} value={signer.id}>{signer.display_name}</option>)}
            </select>
          </label>
          <label>Actif
            <select value={selectedPlacement.assetId} onChange={(event) => {
              const asset = assets.find((candidate) => candidate.id === event.target.value);
              if (asset) {
                updateSelected("assetId", asset.id);
                updateSelected("kind", asset.asset_type);
                updateSelected("required", asset.asset_type === "signature");
              }
            }}>
              {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.label}</option>)}
            </select>
          </label>
          <div className="signature-placement-number-grid">
            <label>Largeur
              <input type="number" min="0.04" max="1" step="0.01" value={selectedPlacement.width.toFixed(2)} onChange={(event) => updateSelected("width", Math.max(0.04, Math.min(1 - selectedPlacement.x, Number(event.target.value))))} />
            </label>
            <label>Hauteur
              <input type="number" min="0.04" max="1" step="0.01" value={selectedPlacement.height.toFixed(2)} onChange={(event) => updateSelected("height", Math.max(0.04, Math.min(1 - selectedPlacement.y, Number(event.target.value))))} />
            </label>
            <label>Rotation
              <input type="number" min="0" max="359" step="1" value={selectedPlacement.rotationDegrees} onChange={(event) => updateSelected("rotationDegrees", Math.max(0, Math.min(359, Number(event.target.value))))} />
            </label>
          </div>
          <label className="signature-placement-required">
            <input type="checkbox" checked={selectedPlacement.required} onChange={(event) => updateSelected("required", event.target.checked)} />
            Champ de signature obligatoire
          </label>
        </div>
      ) : <p className="team-governance-note">Cliquez sur une page pour ajouter un élément, puis faites-le glisser pour le déplacer. Utilisez la poignée en bas à droite pour le redimensionner.</p>}

      <form action={formAction} className="signature-placement-save">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="documentId" value={documentId} />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="placements" value={payload} />
        <button type="submit" className="primary-button" disabled={pending || !readyToSave || placements.length < 1 || placements.length > 100}>
          {pending ? "Enregistrement…" : "Enregistrer les placements"}
        </button>
        {!readyToSave ? <p className="team-governance-note">Ajoutez au moins un champ de signature obligatoire pour chaque signataire.</p> : null}
        {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
        {state.success ? <p className="team-governance-note" role="status">{state.success}</p> : null}
      </form>
    </section>
  );
}
