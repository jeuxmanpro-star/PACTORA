import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getReceiptPdfPageCount, readReceiptPdfPage } from "./receipt-pdf-import";
import { extractReceiptData, getReceiptAmountSuggestion } from "./receipt-extraction";

const mocks = vi.hoisted(() => ({ getDocument: vi.fn(), createWorker: vi.fn(), destroy: vi.fn(), cleanup: vi.fn(), recognize: vi.fn(), terminate: vi.fn() }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ getDocument: mocks.getDocument, GlobalWorkerOptions: {} }));
vi.mock("tesseract.js", () => ({ createWorker: mocks.createWorker }));
const file = { size: 100, type: "application/pdf", arrayBuffer: async () => new TextEncoder().encode("%PDF-1.7").buffer } as File;
const text = "BOUTIQUE WEND KUUNI\nDate 01/01/2027\nTOTAL TTC 5000 FCFA\nMerci de votre visite";
function setup(pageText = text, count = 2) {
  const page = { getTextContent: vi.fn().mockResolvedValue({ items: [{ str: pageText, hasEOL: true }] }), cleanup: mocks.cleanup, getViewport: vi.fn().mockReturnValue({ width: 600, height: 800 }), render: vi.fn().mockReturnValue({ promise: Promise.resolve() }) };
  const pdf = { numPages: count, getPage: vi.fn().mockResolvedValue(page), destroy: mocks.destroy };
  mocks.getDocument.mockReturnValue({ promise: Promise.resolve(pdf), destroy: mocks.destroy });
  return { pdf, page };
}
beforeEach(() => { vi.resetAllMocks(); mocks.destroy.mockResolvedValue(undefined); mocks.terminate.mockResolvedValue(undefined); });
afterEach(() => vi.unstubAllGlobals());
describe("PDF receipt import", () => {
  it("reads the page count and frees the document", async () => {
    setup(); expect(await getReceiptPdfPageCount(file)).toBe(2); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("extracts only the selected page without loading OCR", async () => {
    const { pdf } = setup(); const result = await readReceiptPdfPage(file, 2);
    expect(pdf.getPage).toHaveBeenCalledWith(2); expect(pdf.getPage).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ text, source: "pdf_text", confidence: null, pageNumber: 2 });
    expect(mocks.createWorker).not.toHaveBeenCalled(); expect(mocks.cleanup).toHaveBeenCalledOnce(); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("does not give native PDF text an invented OCR score or silently prefill amounts", async () => {
    setup(); const result = await readReceiptPdfPage(file, 1);
    const parsed = extractReceiptData(result.text.split("\n"), "XOF", result.confidence);
    expect(getReceiptAmountSuggestion(parsed)).toBeNull();
    expect(getReceiptAmountSuggestion(parsed, "pdf_text")).toEqual({ amountMinor: 5000, taxRate: "0" });
  });
  it("still rejects inconsistent native totals and implicit currencies", () => {
    const inconsistent = extractReceiptData(["TOTAL HT 1000 FCFA", "TVA 180", "TOTAL TTC 9999 FCFA"]);
    expect(getReceiptAmountSuggestion(inconsistent, "pdf_text")).toBeNull();
    expect(getReceiptAmountSuggestion(extractReceiptData(["TOTAL TTC 5000"]), "pdf_text")).toBeNull();
  });
  it.each([0, 3, 1.5, NaN])("rejects invalid page %s rather than combining receipts", async (number) => {
    const { pdf } = setup(); await expect(readReceiptPdfPage(file, number)).rejects.toThrow(/page/i);
    expect(pdf.getPage).not.toHaveBeenCalled(); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("rejects oversized input before opening it", async () => {
    await expect(getReceiptPdfPageCount({ ...file, size: 6 * 1024 * 1024 + 1 } as File)).rejects.toThrow(/6 Mo/);
    expect(mocks.getDocument).not.toHaveBeenCalled();
  });
  it("rejects forged PDF bytes", async () => {
    await expect(getReceiptPdfPageCount({ ...file, arrayBuffer: async () => new TextEncoder().encode("not a pdf").buffer } as File)).rejects.toThrow(/PDF/);
    expect(mocks.getDocument).not.toHaveBeenCalled();
  });
  it("refuses documents beyond the page limit and frees resources", async () => {
    setup(text, 51); await expect(getReceiptPdfPageCount(file)).rejects.toThrow(/50 pages/); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("recognizes a scanned page and frees the canvas, worker and PDF", async () => {
    const { page } = setup("1");
    const canvas = { width: 0, height: 0, getContext: vi.fn().mockReturnValue({}) };
    vi.stubGlobal("document", { createElement: () => canvas });
    mocks.recognize.mockResolvedValue({ data: { text, confidence: 91 } });
    mocks.createWorker.mockResolvedValue({ recognize: mocks.recognize, terminate: mocks.terminate });
    const result = await readReceiptPdfPage(file, 1);
    expect(result).toMatchObject({ text, source: "ocr", confidence: 91 });
    expect(page.render).toHaveBeenCalledOnce(); expect(mocks.recognize).toHaveBeenCalledWith(canvas);
    expect(canvas.width).toBe(0); expect(canvas.height).toBe(0);
    expect(mocks.terminate).toHaveBeenCalledOnce(); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("frees OCR resources when recognition fails", async () => {
    setup(""); const canvas = { width: 0, height: 0, getContext: () => ({}) };
    vi.stubGlobal("document", { createElement: () => canvas });
    mocks.recognize.mockRejectedValue(new Error("OCR failed"));
    mocks.createWorker.mockResolvedValue({ recognize: mocks.recognize, terminate: mocks.terminate });
    await expect(readReceiptPdfPage(file, 1)).rejects.toThrow("OCR failed");
    expect(mocks.terminate).toHaveBeenCalledOnce(); expect(mocks.cleanup).toHaveBeenCalledOnce(); expect(mocks.destroy).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
  });
  it("explains password protection without leaving the loading task alive", async () => {
    mocks.getDocument.mockReturnValue({ promise: Promise.reject(Object.assign(new Error("Password"), { name: "PasswordException" })), destroy: mocks.destroy });
    await expect(getReceiptPdfPageCount(file)).rejects.toThrow(/mot de passe/); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("cleans up a broken text page without publishing partial suggestions", async () => {
    const { page } = setup(); page.getTextContent.mockRejectedValue(new Error("broken"));
    await expect(readReceiptPdfPage(file, 1)).rejects.toThrow("broken"); expect(mocks.cleanup).toHaveBeenCalledOnce(); expect(mocks.destroy).toHaveBeenCalledOnce();
  });
});
