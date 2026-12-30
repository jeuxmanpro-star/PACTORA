import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDocument, destroy } = vi.hoisted(() => ({ getDocument: vi.fn(), destroy: vi.fn() }));
vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({ getDocument }));
import { extractPactorAIDocumentText } from "./pactor-ai-document";

describe("PACTOR-AI document extraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    destroy.mockResolvedValue(undefined);
    getDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 2,
        getPage: vi.fn(async (pageNumber: number) => ({
          getTextContent: vi.fn(async () => ({ items: [{ str: pageNumber === 1 ? "Facture client" : "Total TTC 125 000 XOF" }] })),
          cleanup: vi.fn(),
        })),
      }),
      destroy,
    });
  });

  it("extracts bounded UTF-8 text and CSV without invoking the PDF parser", async () => {
    const bytes = new TextEncoder().encode("  Référence;Montant\nFAC-2026-001;125000  ");
    const result = await extractPactorAIDocumentText(bytes, "text/csv", "factures.csv");
    expect(result?.text).toContain("FAC-2026-001;125000");
    expect(result?.pages).toBe(1);
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("extracts PDF text with page markers and releases the parser", async () => {
    const result = await extractPactorAIDocumentText(
      new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
      "application/pdf",
      "contrat.pdf",
    );
    expect(result?.text).toContain("[Page 1]");
    expect(result?.text).toContain("Facture client");
    expect(result?.text).toContain("[Page 2]");
    expect(result?.text).toContain("Total TTC 125 000 XOF");
    expect(result?.pages).toBe(2);
    expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ isEvalSupported: false }));
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("truncates plain text at the configured character limit", async () => {
    const result = await extractPactorAIDocumentText(
      new TextEncoder().encode("A".repeat(30_000)),
      "text/plain",
      "notes.txt",
    );
    expect(result?.text).toHaveLength(24_000);
    expect(result?.truncated).toBe(true);
  });

  it("caps PDF extraction at forty pages and marks the result truncated", async () => {
    const getPage = vi.fn(async (pageNumber: number) => ({
      getTextContent: vi.fn(async () => ({ items: [{ str: "Page " + pageNumber }] })),
      cleanup: vi.fn(),
    }));
    getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 42, getPage }),
      destroy,
    });
    const result = await extractPactorAIDocumentText(
      new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
      "application/pdf",
      "long.pdf",
    );
    expect(result?.pages).toBe(40);
    expect(result?.truncated).toBe(true);
    expect(result?.text).toContain("[Page 40]");
    expect(result?.text).not.toContain("[Page 41]");
    expect(getPage).toHaveBeenCalledTimes(40);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("rejects unsupported formats, invalid PDF signatures and malformed UTF-8", async () => {
    expect(await extractPactorAIDocumentText(new Uint8Array([1]), "application/zip", "archive.zip")).toBeNull();
    expect(await extractPactorAIDocumentText(new Uint8Array([1, 2, 3, 4]), "application/pdf", "fake.pdf")).toBeNull();
    expect(await extractPactorAIDocumentText(new Uint8Array([0xff]), "text/plain", "bad.txt")).toBeNull();
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("enforces the ten-megabyte extraction boundary", async () => {
    expect(await extractPactorAIDocumentText(new Uint8Array(10 * 1024 * 1024 + 1), "text/plain", "large.txt")).toBeNull();
  });
});
