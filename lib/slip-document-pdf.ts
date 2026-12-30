import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage } from "pdf-lib";
import { getSlipKind, layoutSlip, type SlipDocument, type SlipFontKey, type SlipLayout, type SlipMeasure } from "./slip-document";

const fontNames: Record<SlipFontKey, StandardFonts> = {
  sans: StandardFonts.Helvetica,
  sansBold: StandardFonts.HelveticaBold,
  serif: StandardFonts.TimesRoman,
  serifBold: StandardFonts.TimesRomanBold,
  mono: StandardFonts.Courier,
  monoBold: StandardFonts.CourierBold,
};

async function embedSlipFonts(pdf: PDFDocument): Promise<Record<SlipFontKey, PDFFont>> {
  const entries = await Promise.all((Object.keys(fontNames) as SlipFontKey[]).map(async (key) => [key, await pdf.embedFont(fontNames[key])] as const));
  return Object.fromEntries(entries) as Record<SlipFontKey, PDFFont>;
}

/** Text measurer backed by the exact font metrics used in the PDF. */
export async function createSlipMeasurer(): Promise<SlipMeasure> {
  const fonts = await embedSlipFonts(await PDFDocument.create());
  return (text, font, size) => fonts[font].widthOfTextAtSize(text, size);
}

function color(hex: string) {
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
}

export async function renderSlipPdf(doc: SlipDocument): Promise<{ bytes: Uint8Array; layout: SlipLayout }> {
  const pdf = await PDFDocument.create();
  const fonts = await embedSlipFonts(pdf);
  const layout = layoutSlip(doc, (text, font, size) => fonts[font].widthOfTextAtSize(text, size));
  const images = new Map<string, PDFImage>();
  pdf.setTitle(`${doc.title || getSlipKind(doc.kind).title} ${doc.number}`.trim());
  pdf.setAuthor(doc.issuer.name);
  pdf.setCreator("PACTORA");
  pdf.setProducer("PACTORA");

  for (const source of layout.pages) {
    const page = pdf.addPage([source.width, source.height]);
    const H = source.height;
    for (const op of source.ops) {
      if (op.type === "text") {
        page.drawText(op.text, { x: op.x, y: H - op.y, size: op.size, font: fonts[op.font], color: color(op.color) });
      } else if (op.type === "line") {
        page.drawLine({ start: { x: op.x1, y: H - op.y1 }, end: { x: op.x2, y: H - op.y2 }, thickness: op.width, color: color(op.color), dashArray: op.dash });
      } else if (op.type === "rect") {
        page.drawRectangle({
          x: op.x, y: H - op.y - op.h, width: op.w, height: op.h,
          color: op.fill ? color(op.fill) : undefined,
          borderColor: op.stroke ? color(op.stroke) : undefined,
          borderWidth: op.stroke ? op.strokeWidth ?? 1 : 0,
          borderDashArray: op.dash,
        });
      } else {
        let image = images.get(op.src);
        if (!image) { image = await pdf.embedPng(op.src); images.set(op.src, image); }
        // pdf-lib rotates around the bottom-left corner; keep the image centred on its own middle.
        const angle = (-op.rotation * Math.PI) / 180;
        const cx = op.x + op.w / 2;
        const cy = H - (op.y + op.h / 2);
        const x = cx - (Math.cos(angle) * op.w) / 2 + (Math.sin(angle) * op.h) / 2;
        const y = cy - (Math.sin(angle) * op.w) / 2 - (Math.cos(angle) * op.h) / 2;
        page.drawImage(image, { x, y, width: op.w, height: op.h, rotate: degrees(-op.rotation), opacity: op.opacity });
      }
    }
  }
  return { bytes: await pdf.save(), layout };
}
