import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { importPactPackage } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const BUCKET = "pactora-private-documents";
type Context = { params: Promise<{ organizationId: string; documentId: string }> };

function color(value: unknown, fallback = "#172033") {
  const hex = typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
}
function printable(value: unknown) {
  return String(value ?? "").normalize("NFC").replace(/[^\u0009\u000a\u000d\u0020-\u00ff]/g, "?");
}
function safeFilename(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90) || "document";
}
function topY(page: PDFPage, y: number, height = 0) { return page.getHeight() - y - height; }

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, documentId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  const { data: document } = await supabase.from("documents").select("id,title")
    .eq("id", documentId).eq("organization_id", organizationId).is("archived_at", null).maybeSingle();
  if (!document) return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
  const { data: version } = await supabase.from("document_versions").select("storage_path,mime_type")
    .eq("document_id", documentId).eq("organization_id", organizationId)
    .eq("mime_type", "application/vnd.pactora.document").order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!version) return NextResponse.json({ error: "Aucun document natif .pact disponible." }, { status: 415 });
  const { data: blob, error } = await supabase.storage.from(BUCKET).download(version.storage_path);
  if (error || !blob) return NextResponse.json({ error: "Lecture du document impossible." }, { status: 500 });

  try {
    const parsed = importPactPackage(new Uint8Array(await blob.arrayBuffer()));
    const pdf = await PDFDocument.create();
    pdf.setTitle(parsed.manifest.document.title);
    pdf.setCreator("PACTORA");
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
    const assets = new Map<string, Uint8Array>(parsed.assets);
    const pages = new Map<string, PDFPage>();
    for (const sourcePage of parsed.manifest.document.pages) {
      pages.set(sourcePage.id, pdf.addPage([sourcePage.widthPt, sourcePage.heightPt]));
    }
    for (const element of parsed.manifest.document.elements) {
      const page = pages.get(String(element.pageId));
      if (!page) continue;
      const x = Number(element.x), y = Number(element.y), width = Number(element.width), height = Number(element.height);
      const rotation = Number(element.rotation ?? 0);
      if (element.kind === "text") {
        const font: PDFFont = element.fontWeight === "bold" ? bold : element.fontStyle === "italic" ? italic : regular;
        const size = Math.max(4, Math.min(144, Number(element.fontSize ?? 12)));
        const lines = printable(element.text).split(/\r?\n/);
        const lineHeight = Number(element.lineHeight ?? size * 1.25);
        lines.slice(0, 100).forEach((line, index) => {
          const textWidth = font.widthOfTextAtSize(line, size);
          const alignment = element.textAlign === "center" ? (width - textWidth) / 2 : element.textAlign === "right" ? width - textWidth : 0;
          page.drawText(line, {
          x: x + Math.max(0, alignment), y: topY(page, y + index * lineHeight, size), size, font,
          color: color(element.color), maxWidth: Math.max(1, width),
          rotate: rotation ? { type: "degrees", angle: rotation } : undefined,
          });
        });
      } else if (element.kind === "shape") {
        const shapeColor = color(element.fill, "#ffffff");
        const borderColor = color(element.stroke, "#172033");
        const borderWidth = Math.max(0, Math.min(20, Number(element.strokeWidth ?? 1)));
        if (element.shape === "ellipse") {
          page.drawEllipse({ x: x + width / 2, y: topY(page, y, height) + height / 2, xScale: width / 2, yScale: height / 2, color: shapeColor, borderColor, borderWidth, rotate: { type: "degrees", angle: rotation } });
        } else if (element.shape === "line") {
          page.drawLine({ start: { x, y: topY(page, y) }, end: { x: x + width, y: topY(page, y + height) }, thickness: Math.max(0.5, borderWidth), color: borderColor });
        } else {
          page.drawRectangle({ x, y: topY(page, y, height), width, height, color: shapeColor, borderColor, borderWidth, rotate: { type: "degrees", angle: rotation } });
        }
      } else if (element.kind === "image" || element.kind === "stamp") {
        const path = String(element.assetPath ?? "");
        const meta = parsed.manifest.assets.find((asset) => asset.path === path);
        const bytes = assets.get(path);
        if (!meta || !bytes) continue;
        if (meta.mediaType === "image/webp") throw new Error("Une image WebP importée ne peut pas être intégrée au PDF. Convertissez-la en PNG depuis le Studio.");
        const image = meta.mediaType === "image/png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        const fitted = image.scale(Math.min(width / image.width, height / image.height));
        page.drawImage(image, { x: x + (width - fitted.width) / 2, y: topY(page, y, height) + (height - fitted.height) / 2, width: fitted.width, height: fitted.height, rotate: { type: "degrees", angle: rotation } });
      } else if (element.kind === "table" && Array.isArray(element.rows)) {
        const rows = element.rows as unknown[][];
        const rowHeight = height / Math.max(1, rows.length);
        rows.slice(0, 100).forEach((row, rowIndex) => {
          const cellWidth = width / Math.max(1, row.length);
          row.slice(0, 20).forEach((cell, cellIndex) => {
            const cellX = x + cellIndex * cellWidth;
            const cellY = y + rowIndex * rowHeight;
            page.drawRectangle({ x: cellX, y: topY(page, cellY, rowHeight), width: cellWidth, height: rowHeight, borderColor: rgb(0.78, 0.81, 0.86), borderWidth: 0.5 });
            page.drawText(printable(cell), { x: cellX + 4, y: topY(page, cellY + 4, 9), size: 9, font: regular, color: rgb(0.12, 0.16, 0.22), maxWidth: Math.max(1, cellWidth - 8) });
          });
        });
      }
    }
    const bytes = await pdf.save({ useObjectStreams: true });
    const pdfBlob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
    return new Response(pdfBlob, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename(document.title)}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Génération PDF impossible." }, { status: 422 });
  }
}
