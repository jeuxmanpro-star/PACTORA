/**
 * Builds a standards-compliant, single-page PDF containing a JPEG-rendered
 * document page. The canvas composition is flattened intentionally so the
 * visible signature placement is preserved across PDF viewers.
 */
export function buildSinglePagePdf(jpeg: Uint8Array, pixelWidth: number, pixelHeight: number): Uint8Array {
  if (!Number.isInteger(pixelWidth) || !Number.isInteger(pixelHeight) || pixelWidth < 1 || pixelHeight < 1) {
    throw new Error("PDF page dimensions must be positive integers.");
  }
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[jpeg.length - 2] !== 0xff || jpeg[jpeg.length - 1] !== 0xd9) {
    throw new Error("A complete JPEG image is required to create the PDF page.");
  }
  const scale = Math.min(1, 1440 / Math.max(pixelWidth, pixelHeight));
  const pageWidth = (pixelWidth * scale * 0.75).toFixed(3);
  const pageHeight = (pixelHeight * scale * 0.75).toFixed(3);
  const content = new TextEncoder().encode(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`);
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let length = 0;
  const append = (part: Uint8Array) => { parts.push(part); length += part.length; };
  const object = (id: number, body: Uint8Array[]) => {
    offsets[id] = length;
    append(encoder.encode(`${id} 0 obj\n`));
    for (const chunk of body) append(chunk);
    append(encoder.encode("\nendobj\n"));
  };

  append(encoder.encode("%PDF-1.4\n%PACTORA\n"));
  object(1, [encoder.encode("<< /Type /Catalog /Pages 2 0 R >>")]);
  object(2, [encoder.encode("<< /Type /Pages /Kids [3 0 R] /Count 1 >>")]);
  object(3, [encoder.encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`)]);
  object(4, [
    encoder.encode(`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
    jpeg,
    encoder.encode("\nendstream"),
  ]);
  object(5, [encoder.encode(`<< /Length ${content.length} >>\nstream\n`), content, encoder.encode("endstream")]);

  const xrefOffset = length;
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (let id = 1; id <= 5; id++) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  append(encoder.encode(xref));

  const output = new Uint8Array(length);
  let cursor = 0;
  for (const part of parts) { output.set(part, cursor); cursor += part.length; }
  return output;
}
