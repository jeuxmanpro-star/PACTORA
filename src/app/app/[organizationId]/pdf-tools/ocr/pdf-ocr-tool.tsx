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
  const [exportingWord, setExportingWord] = useState(false);

  async function recognize() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setOutput("");
    setProgress("Analyse du document…");
    const cleanup = {
      terminateWorker: null as (() => Promise<unknown>) | null,
      destroyPdf: null as (() => Promise<void>) | null,
    };
    let recognizeWithWorker: ((source: File | HTMLCanvasElement) => Promise<string>) | null = null;

    async function getRecognizer() {
      if (!recognizeWithWorker) {
        setProgress("Chargement du moteur OCR…");
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("fra+eng", 1, {
          logger: (event: { status?: string; progress?: number }) => {
            const percent = typeof event.progress === "number" ? ` ${Math.round(event.progress * 100)} %` : "";
            if (event.status) setProgress(`Moteur OCR : ${event.status}${percent}`);
          },
        });
        recognizeWithWorker = async (source) => (await worker.recognize(source)).data.text.trim();
        cleanup.terminateWorker = () => worker.terminate();
      }
      return recognizeWithWorker;
    }

    try {
      if (file.type.startsWith("image/")) {
        const recognizeImage = await getRecognizer();
        setProgress("Reconnaissance du texte dans l’image…");
        const text = await recognizeImage(file);
        setOutput(text);
        setProgress("Reconnaissance terminée. Vous pouvez corriger le texte puis l’exporter.");
        return;
      }

      const { extractPdfText, shouldUsePdfText } = await import("@/lib/pdf-text-extraction");
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const bytes = await file.arrayBuffer();
      const pdfDocument = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
      cleanup.destroyPdf = () => pdfDocument.destroy();
      if (pdfDocument.numPages > MAX_PAGES) {
        throw new Error(`Ce PDF contient ${pdfDocument.numPages} pages. La limite est de ${MAX_PAGES} pages par traitement.`);
      }
      if (pdfDocument.numPages < 1) throw new Error("Le PDF ne contient aucune page.");

      const pages: string[] = [];
      let extractedPages = 0;
      let ocrPages = 0;
      for (let number = 1; number <= pdfDocument.numPages; number++) {
        setProgress(`Analyse de la page ${number} sur ${pdfDocument.numPages}…`);
        const page = await pdfDocument.getPage(number);
        let pageText = "";
        try {
          const textContent = await page.getTextContent();
          pageText = extractPdfText(textContent.items as Array<{ str?: string; transform?: number[]; width?: number; hasEOL?: boolean }>);
          if (shouldUsePdfText(pageText)) {
            extractedPages += 1;
          } else {
            const recognizeImage = await getRecognizer();
            setProgress(`Page ${number} : reconnaissance OCR…`);
            const initial = page.getViewport({ scale: 1 });
            const scale = Math.min(2, 2400 / Math.max(initial.width, initial.height));
            const viewport = page.getViewport({ scale });
            const canvas = window.document.createElement("canvas");
            canvas.width = Math.max(1, Math.floor(viewport.width));
            canvas.height = Math.max(1, Math.floor(viewport.height));
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) throw new Error("Impossible de préparer l’image de la page.");
            await page.render({ canvasContext: context, viewport }).promise;
            pageText = await recognizeImage(canvas);
            canvas.width = 0;
            canvas.height = 0;
            ocrPages += 1;
          }
        } finally {
          page.cleanup();
        }
        pages.push(`--- PAGE ${number} ---\n${pageText}`);
        setOutput(pages.join("\n\n"));
      }
      setProgress(`Terminé : ${extractedPages} page(s) extraites directement et ${ocrPages} page(s) reconnues par OCR.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La reconnaissance du document a échoué.");
      setProgress("");
    } finally {
      if (cleanup.terminateWorker) await cleanup.terminateWorker().catch(() => undefined);
      if (cleanup.destroyPdf) await cleanup.destroyPdf().catch(() => undefined);
      setBusy(false);
    }
  }

  async function downloadWord() {
    if (!output.trim() || exportingWord) return;
    setExportingWord(true);
    setError("");
    try {
      const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
      const pageTexts = output.split(/--- PAGE \d+ ---/).map((page) => page.trim()).filter(Boolean);
      const sections = pageTexts.map((pageText, index) => ({
        properties: {},
        children: [
          new Paragraph({ text: `Page ${index + 1}`, heading: HeadingLevel.HEADING_2 }),
          ...pageText.split(/\r?\n/).map((line) => new Paragraph({
            children: line ? [new TextRun({ text: line })] : [new TextRun({ text: " " })],
          })),
        ],
      }));
      const document = new Document({ sections });
      const blob = await Packer.toBlob(document);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = `${file?.name.replace(/\.(pdf|png|jpe?g|webp)$/i, "") || "document"}-ocr-editable.docx`;
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setProgress("Document Word créé. Le texte OCR est modifiable ; la mise en page originale peut nécessiter des ajustements.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La création du document Word a échoué.");
    } finally {
      setExportingWord(false);
    }
  }

  async function copyOutput() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setProgress("Texte copié dans le presse-papiers.");
    } catch {
      setError("Copie automatique refusée. Sélectionnez le texte dans la zone puis utilisez Ctrl+C.");
    }
  }

  function downloadText() {
    if (!output) return;
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    link.download = `${file?.name.replace(/\.(pdf|png|jpe?g|webp)$/i, "") || "document"}-ocr.txt`;
    window.document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA PDF STUDIO</p><h2>Reconnaissance de texte (OCR)</h2></div></div>
      <p>Extrayez le texte d’un PDF scanné ou d’une image contenant des écritures. Corrigez le résultat, copiez-le ou créez un document Word éditable. La reconnaissance fonctionne dans votre navigateur avec le français et l’anglais.</p>
      <label className="field-label" htmlFor="pdf-ocr-file">Document PDF ou image à analyser</label>
      <input id="pdf-ocr-file" type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" className="form-input" disabled={busy}
        onChange={(event) => { const nextFile = event.target.files?.[0] ?? null; setOutput(""); setError(""); setProgress(""); if (nextFile && nextFile.size > (nextFile.type.startsWith("image/") ? 20 * 1024 * 1024 : MAX_FILE_SIZE)) { setFile(null); setError("Le PDF doit faire 30 Mo maximum et l’image 20 Mo maximum."); } else { setFile(nextFile); } }} />
      <p className="team-governance-note">L’export Word reconstruit le texte reconnu par page ; il ne reproduit pas encore exactement les colonnes, tableaux, polices ou images du PDF original. PDF de 30 Mo et 20 pages maximum ; images de 20 Mo maximum. Le PDF et les images de pages restent traités dans votre navigateur et ne sont pas envoyés à PACTORA. Le moteur OCR et ses modèles linguistiques sont chargés depuis le réseau lors de la première utilisation.</p>
      <div className="workspace-actions">
        <button type="button" className="primary-button" disabled={!file || busy} onClick={() => void recognize()}>{busy ? "Reconnaissance en cours…" : "Lancer la reconnaissance OCR"}</button>
        <button type="button" className="quiet-button" disabled={!output || busy} onClick={() => void copyOutput()}>Copier le texte</button>
        <button type="button" className="quiet-button" disabled={!output || busy} onClick={downloadText}>Télécharger le texte (.txt)</button>
        <button type="button" className="quiet-button" disabled={!output || busy || exportingWord} onClick={() => void downloadWord()}>{exportingWord ? "Création Word…" : "Exporter vers Word (.docx)"}</button>
      </div>
      {progress && <p role="status" aria-live="polite" className="team-governance-note">{progress}</p>}
      {error && <p role="alert" className="auth-error">{error}</p>}
      {output && <div className="mt-4"><label className="field-label" htmlFor="pdf-ocr-output">Texte reconnu</label><textarea id="pdf-ocr-output" className="form-input min-h-80 w-full" value={output} onChange={(event) => setOutput(event.target.value)} aria-label="Texte OCR modifiable" /></div>}
    </section>
  );
}
