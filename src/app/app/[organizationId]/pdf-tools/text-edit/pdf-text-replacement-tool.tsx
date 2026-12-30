"use client";

import { useMemo, useState } from "react";
import type { PdfLayoutLine, PdfLayoutItem } from "@/lib/pdf-layout";

type EditableLine = PdfLayoutLine & {
  id: string;
  pageNumber: number;
  replacement: string;
  backgroundColor: string;
  textColor: string;
};

const MAX_PDF_BYTES = 30 * 1024 * 1024;
const MAX_PDF_PAGES = 30;

function toHex(red: number, green: number, blue: number): string {
  return "#" + [red, green, blue].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");
}

function fromHex(value: string): [number, number, number] {
  const hex = value.replace("#", "");
  return [
    Number.parseInt(hex.slice(0, 2), 16) / 255,
    Number.parseInt(hex.slice(2, 4), 16) / 255,
    Number.parseInt(hex.slice(4, 6), 16) / 255,
  ];
}

export function PdfTextReplacementTool() {
  const [file, setFile] = useState<File | null>(null);
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const selected = useMemo(() => lines.find((line) => line.id === selectedId) ?? null, [lines, selectedId]);
  const changedCount = lines.filter((line) => line.replacement !== line.text).length;

  async function loadPdf(nextFile: File) {
    if (nextFile.type !== "application/pdf" && !nextFile.name.toLowerCase().endsWith(".pdf")) {
      setError("Sélectionnez un fichier PDF.");
      return;
    }
    if (nextFile.size > MAX_PDF_BYTES) {
      setError("Le PDF dépasse la limite de 30 Mo.");
      return;
    }
    setBusy(true);
    setError("");
    setProgress("Lecture des pages et repérage des lignes…");
    setFile(nextFile);
    setLines([]);
    setSelectedId(null);
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const { buildPdfLayoutLines } = await import("@/lib/pdf-layout");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(await nextFile.arrayBuffer()) }).promise;
      try {
        if (pdf.numPages > MAX_PDF_PAGES) throw new Error(`Le PDF contient ${pdf.numPages} pages. La limite est de ${MAX_PDF_PAGES} pages.`);
        const found: EditableLine[] = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          setProgress(`Analyse de la page ${pageNumber}/${pdf.numPages}…`);
          const page = await pdf.getPage(pageNumber);
          try {
            const viewport = page.getViewport({ scale: 1 });
            const textContent = await page.getTextContent();
            const pageLines = buildPdfLayoutLines(textContent.items as unknown as PdfLayoutItem[], viewport.width);
            if (!pageLines.length) continue;
            const canvas = window.document.createElement("canvas");
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) throw new Error("Impossible de préparer l’aperçu de la page.");
            await page.render({ canvasContext: context, viewport }).promise;
            pageLines.forEach((line, lineIndex) => {
              const [viewportX, viewportY] = viewport.convertToViewportPoint(line.x, line.y);
              const sampleX = Math.max(0, Math.min(canvas.width - 1, Math.floor(viewportX + Math.min(line.width / 2, 8))));
              const sampleY = Math.max(0, Math.min(canvas.height - 1, Math.floor(viewportY - line.fontSize * 0.95)));
              const pixel = context.getImageData(sampleX, sampleY, 1, 1).data;
              const luminance = pixel[0] * 0.299 + pixel[1] * 0.587 + pixel[2] * 0.114;
              found.push({
                ...line,
                id: `${pageNumber}-${lineIndex}`,
                pageNumber,
                replacement: line.text,
                backgroundColor: toHex(pixel[0], pixel[1], pixel[2]),
                textColor: luminance < 128 ? "#ffffff" : "#111111",
              });
            });
            canvas.width = 0;
            canvas.height = 0;
          } finally {
            page.cleanup();
          }
        }
        setLines(found);
        setSelectedId(found[0]?.id ?? null);
        setProgress(found.length
          ? `${found.length} ligne(s) de texte détectée(s). Sélectionnez une ligne pour la remplacer.`
          : "Aucun texte sélectionnable détecté. Pour les pages scannées, lancez d’abord l’OCR.");
      } finally {
        await pdf.destroy();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’analyser ce PDF.");
      setProgress("");
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  function updateSelected(patch: Partial<Pick<EditableLine, "replacement" | "backgroundColor" | "textColor">>) {
    if (!selectedId) return;
    setLines((current) => current.map((line) => line.id === selectedId ? { ...line, ...patch } : line));
  }

  async function exportPdf() {
    if (!file || changedCount === 0 || exporting) return;
    setExporting(true);
    setError("");
    setProgress("Application des remplacements dans le PDF…");
    try {
      const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
      const pdf = await PDFDocument.load(await file.arrayBuffer());
      const fontCache = new Map<string, Awaited<ReturnType<typeof pdf.embedFont>>>();
      for (const line of lines) {
        if (line.replacement === line.text) continue;
        const page = pdf.getPage(line.pageNumber - 1);
        const fontName = line.bold
          ? line.italic ? StandardFonts.HelveticaBoldOblique : StandardFonts.HelveticaBold
          : line.italic ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica;
        let font = fontCache.get(fontName);
        if (!font) {
          font = await pdf.embedFont(fontName);
          fontCache.set(fontName, font);
        }
        const fontSize = Math.max(4, Math.min(96, line.fontSize));
        const replacementWidth = line.replacement ? font.widthOfTextAtSize(line.replacement, fontSize) : 0;
        const patchWidth = Math.max(line.width, replacementWidth) + 4;
        const x = line.alignment === "center"
          ? line.x + line.width / 2 - patchWidth / 2
          : line.alignment === "right" ? line.x + line.width - patchWidth : line.x;
        const y = Math.max(0, line.y - fontSize * 0.28);
        const [backgroundRed, backgroundGreen, backgroundBlue] = fromHex(line.backgroundColor);
        const [textRed, textGreen, textBlue] = fromHex(line.textColor);
        page.drawRectangle({
          x: Math.max(0, x),
          y,
          width: patchWidth,
          height: fontSize * 1.25,
          color: rgb(backgroundRed, backgroundGreen, backgroundBlue),
        });
        if (line.replacement.length) {
          page.drawText(line.replacement, {
            x: Math.max(0, x) + 2,
            y: line.y,
            size: fontSize,
            font,
            color: rgb(textRed, textGreen, textBlue),
            maxWidth: Math.max(1, patchWidth - 4),
          });
        }
      }
      const bytes = await pdf.save();
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const blob = new Blob([buffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = `${file.name.replace(/\\.pdf$/i, "")}-texte-remplace.pdf`;
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setProgress("PDF exporté. Vérifiez visuellement les lignes remplacées, surtout sur les fonds texturés ou les textes longs.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L’export PDF a échoué. Certains caractères ou polices peuvent ne pas être pris en charge.");
      setProgress("");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="workspace-section space-y-5">
      <div className="file-card space-y-3 p-5">
        <p className="eyebrow">PACTORA PDF STUDIO</p>
        <h2 className="text-xl font-semibold">Remplacer du texte existant</h2>
        <p className="text-sm text-[var(--muted)]">Détectez les lignes de texte d’un PDF, modifiez leur contenu puis exportez une copie locale. Le fond est échantillonné près de la ligne et le style typographique est rapproché avec une police PDF standard.</p>
        <label className="field-label" htmlFor="pdf-text-replace-file">PDF à modifier</label>
        <input id="pdf-text-replace-file" type="file" accept="application/pdf,.pdf" className="form-input" disabled={busy || exporting} onChange={(event) => {
          const next = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (next) void loadPdf(next);
        }} />
        {busy || exporting ? <p role="status" className="team-governance-note">{progress}</p> : null}
        {error ? <p role="alert" className="auth-error">{error}</p> : null}
        {progress && !busy && !exporting ? <p role="status" className="team-governance-note">{progress}</p> : null}
        <p className="text-xs text-[var(--muted)]">Important : le remplacement masque visuellement l’ancien texte et dessine le nouveau par-dessus. Le contenu d’origine peut rester récupérable par extraction. Ce n’est pas une fonction de caviardage sécurisé ; utilisez l’outil de caviardage dédié pour supprimer des informations confidentielles.</p>
      </div>

      {lines.length ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
          <div className="file-card space-y-2 p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-semibold">Lignes détectées</h3>
              <span className="text-xs text-[var(--muted)]">{changedCount} modifiée(s)</span>
            </div>
            <div className="max-h-[560px] space-y-1 overflow-auto">
              {lines.map((line) => (
                <button key={line.id} type="button" onClick={() => setSelectedId(line.id)} className={selectedId === line.id ? "w-full rounded-lg border border-[var(--accent)] bg-[var(--surface)] p-3 text-left" : "w-full rounded-lg border border-[var(--line)] p-3 text-left hover:bg-[var(--surface)]"}>
                  <span className="mb-1 block text-xs text-[var(--muted)]">Page {line.pageNumber} · {line.fontSize.toFixed(1)} pt</span>
                  <span className="block break-words text-sm">{line.replacement || <i>(texte effacé visuellement)</i>}</span>
                </button>
              ))}
            </div>
          </div>

          {selected ? (
            <div className="file-card space-y-3 p-4">
              <h3 className="font-semibold">Remplacer la ligne sélectionnée</h3>
              <p className="text-xs text-[var(--muted)]">Page {selected.pageNumber} · position {Math.round(selected.x)}, {Math.round(selected.y)} · {selected.alignment}</p>
              <label className="field-label" htmlFor="pdf-text-original">Texte original</label>
              <textarea id="pdf-text-original" className="form-input min-h-20 w-full" value={selected.text} readOnly />
              <label className="field-label" htmlFor="pdf-text-replacement">Nouveau texte</label>
              <textarea id="pdf-text-replacement" className="form-input min-h-24 w-full" value={selected.replacement} onChange={(event) => updateSelected({ replacement: event.target.value })} maxLength={500} />
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm">Couleur du fond<input className="mt-2 block h-10 w-full" type="color" value={selected.backgroundColor} onChange={(event) => updateSelected({ backgroundColor: event.target.value })} /></label>
                <label className="text-sm">Couleur du texte<input className="mt-2 block h-10 w-full" type="color" value={selected.textColor} onChange={(event) => updateSelected({ textColor: event.target.value })} /></label>
              </div>
              <p className="text-xs text-[var(--muted)]">Le texte long peut déborder sur les éléments voisins. Les polices incorporées du PDF ne sont pas réutilisées dans cette première version.</p>
              <button type="button" className="primary-button w-full" disabled={!file || changedCount === 0 || exporting} onClick={() => void exportPdf()}>
                {exporting ? "Export en cours…" : `Exporter la copie PDF (${changedCount} remplacement(s))`}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
