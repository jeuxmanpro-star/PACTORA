"use client";

import { useState } from "react";

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const MAX_PAGES = 20;

export function PdfOcrTool() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  async function recognize() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setOutput("");
    setProgress("Préparation du moteur OCR…");
    let worker: { recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> } | null = null;
    let pdfDocument: { numPages: number; getPage: (page: number) => Promise<{ getViewport: (options: { scale: number }) => { width: number; height: number }; render: (options: { canvas: HTMLCanvasElement; canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> }; cleanup: () => void }>; destroy: () => Promise<void> } | null = null;
    try {
      const [{ createWorker }, pdfjs] = await Promise.all([
        import("tesseract.js"),
        import("pdfjs-dist/legacy/build/pdf.mjs"),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const bytes = await file.arrayBuffer();
      pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
      if (pdfDocument.numPages > MAX_PAGES) {
        throw new Error(`Ce PDF contient ${pdfDocument.numPages} pages. La limite OCR est de ${MAX_PAGES} pages par traitement.`);
      }
      if (pdfDocument.numPages < 1) throw new Error("Le PDF ne contient aucune page.");

      worker = await createWorker("fra+eng", 1, {
        logger: (event: { status?: string; progress?: number }) => {
          const percent = typeof event.progress === "number" ? ` ${Math.round(event.progress * 100)} %` : "";
          if (event.status) setProgress(`Moteur OCR : ${event.status}${percent}`);
        },
      });

      const pages: string[] = [];
      for (let number = 1; number <= pdfDocument.numPages; number++) {
        setProgress(`Lecture de la page ${number} sur ${pdfDocument.numPages}…`);
        const page = await pdfDocument.getPage(number);
        const initial = page.getViewport({ scale: 1 });
        const scale = Math.min(2, 2400 / Math.max(initial.width, initial.height));
        const viewport = page.getViewport({ scale });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Impossible de préparer l’image de la page.");
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const result = await worker.recognize(canvas);
        pages.push(`--- PAGE ${number} ---\n${result.data.text.trim()}`);
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
        setOutput(pages.join("\n\n"));
      }
      setProgress(`Reconnaissance terminée : ${pdfDocument.numPages} page(s) traitée(s).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La reconnaissance du document a échoué.");
      setProgress("");
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      if (pdfDocument) await pdfDocument.destroy().catch(() => undefined);
      setBusy(false);
    }
  }

  function downloadText() {
    if (!output) return;
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = `${file?.name.replace(/\\.pdf$/i, "") || "document"}-ocr.txt`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Reconnaissance de texte (OCR)</h2></div></div>
      <p>Transformez les pages numérisées en texte copiable et téléchargeable. La reconnaissance fonctionne dans votre navigateur avec le français et l’anglais.</p>
      <label className="field-label" htmlFor="pdf-ocr-file">Document PDF à analyser</label>
      <input id="pdf-ocr-file" type="file" accept="application/pdf,.pdf" className="form-input" disabled={busy}
        onChange={(event) => { setFile(event.target.files?.[0] ?? null); setOutput(""); setError(""); setProgress(""); }} />
      <p className="team-governance-note">Maximum 30 Mo et 20 pages par traitement. Le PDF n’est pas envoyé à PACTORA : seules les ressources linguistiques du moteur sont téléchargées lors de sa première utilisation.</p>
      <div className="workspace-actions">
        <button type="button" className="primary-button" disabled={!file || busy} onClick={() => void recognize()}>{busy ? "Reconnaissance en cours…" : "Lancer la reconnaissance OCR"}</button>
        <button type="button" className="quiet-button" disabled={!output || busy} onClick={downloadText}>Télécharger le texte (.txt)</button>
      </div>
      {progress && <p role="status" aria-live="polite" className="team-governance-note">{progress}</p>}
      {error && <p role="alert" className="auth-error">{error}</p>}
      {output && <div className="mt-4"><label className="field-label" htmlFor="pdf-ocr-output">Texte reconnu</label><textarea id="pdf-ocr-output" className="form-input min-h-80 w-full" readOnly value={output} /></div>}
    </section>
  );
}
