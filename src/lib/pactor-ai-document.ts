import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export type PactorAIDocumentText = { text: string; pages: number; truncated: boolean };

const MAX_PDF_PAGES = 40;
const MAX_EXTRACTED_CHARACTERS = 24_000;

function normalizeText(value: string): string {
  return value.replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractPactorAIDocumentText(
  bytes: Uint8Array, mimeType: string, filename: string,
): Promise<PactorAIDocumentText | null> {
  if (bytes.byteLength < 1 || bytes.byteLength > 10 * 1024 * 1024) return null;
  if (mimeType === "text/plain" || mimeType === "text/csv") {
    let decoded: string;
    try { decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; }
    const text = normalizeText(decoded);
    return text ? { text: text.slice(0, MAX_EXTRACTED_CHARACTERS), pages: 1, truncated: text.length > MAX_EXTRACTED_CHARACTERS } : null;
  }
  if (mimeType !== "application/pdf" || !filename.toLowerCase().endsWith(".pdf")) return null;
  if (bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) return null;

  let pdf: Awaited<ReturnType<ReturnType<typeof getDocument>["promise"] extends never ? never : () => Promise<never>>> | null = null;
  try {
    const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, disableFontFace: true });
    const document = await task.promise;
    pdf = document as never;
    if (document.numPages < 1) return null;
    const pageCount = Math.min(document.numPages, MAX_PDF_PAGES);
    const sections: string[] = [];
    let total = 0;
    let truncated = document.numPages > MAX_PDF_PAGES;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = normalizeText(content.items.flatMap((item) => "str" in item && typeof item.str === "string" ? [item.str] : []).join(" "));
      page.cleanup();
      if (!pageText) continue;
      const section = "[Page " + pageNumber + "]\n" + pageText;
      const remaining = MAX_EXTRACTED_CHARACTERS - total;
      if (remaining <= 0) { truncated = true; break; }
      if (section.length > remaining) { sections.push(section.slice(0, remaining)); truncated = true; break; }
      sections.push(section); total += section.length;
    }
    const text = sections.join("\n\n");
    return text ? { text, pages: pageCount, truncated } : null;
  } catch {
    return null;
  } finally {
    if (pdf && typeof (pdf as { destroy?: unknown }).destroy === "function") {
      await (pdf as { destroy: () => Promise<void> }).destroy().catch(() => undefined);
    }
  }
}
