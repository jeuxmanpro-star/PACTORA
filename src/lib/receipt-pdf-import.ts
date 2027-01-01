import { extractPdfText, shouldUsePdfText } from "./pdf-text-extraction";

const MAX_BYTES = 6 * 1024 * 1024;
const MAX_PAGES = 50;
export type ReceiptPdfPage = { text: string; source: "pdf_text" | "ocr"; confidence: number | null; pageNumber: number };

async function openPdf(file: File) {
  if (file.size > MAX_BYTES) throw new Error("Justificatif trop volumineux : 6 Mo maximum.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error("Ce fichier n’est pas un PDF valide.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages < 1 || pdf.numPages > MAX_PAGES) throw new Error("Choisissez un PDF contenant de 1 à 50 pages.");
    return pdf;
  } catch (cause) {
    await task.destroy().catch(() => undefined);
    if (cause instanceof Error && cause.name === "PasswordException") throw new Error("Ce PDF est protégé par un mot de passe. Importez une copie déverrouillée.");
    throw cause;
  }
}

export async function getReceiptPdfPageCount(file: File): Promise<number> {
  const pdf = await openPdf(file);
  try { return pdf.numPages; } finally { await pdf.destroy(); }
}

/** Each page is analyzed in isolation: multiple receipts must never become one expense. */
export async function readReceiptPdfPage(file: File, pageNumber: number, onProgress: (message: string) => void = () => undefined): Promise<ReceiptPdfPage> {
  const pdf = await openPdf(file);
  try {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error("Choisissez une page valide du PDF.");
    const page = await pdf.getPage(pageNumber);
    try {
      onProgress(`Lecture du texte de la page ${pageNumber}…`);
      const content = await page.getTextContent();
      const text = extractPdfText(content.items.filter((item) => "str" in item));
      if (shouldUsePdfText(text)) return { text, source: "pdf_text", confidence: null, pageNumber };
      onProgress(`Page ${pageNumber} numérisée : chargement du moteur OCR…`);
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("fra+eng", 1, { logger: (event) => {
        if (event.status === "recognizing text") onProgress(`Lecture de la page ${pageNumber}… ${Math.round(event.progress * 100)} %`);
      } });
      const canvas = document.createElement("canvas");
      try {
        const initial = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2, 2400 / Math.max(initial.width, initial.height)) });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Impossible de préparer l’image de la page.");
        await page.render({ canvasContext: context, viewport }).promise;
        const { data } = await worker.recognize(canvas);
        return { text: data.text.trim(), source: "ocr", confidence: Number.isFinite(data.confidence) ? data.confidence : null, pageNumber };
      } finally {
        canvas.width = 0; canvas.height = 0;
        await worker.terminate().catch(() => undefined);
      }
    } finally { page.cleanup(); }
  } finally { await pdf.destroy(); }
}
