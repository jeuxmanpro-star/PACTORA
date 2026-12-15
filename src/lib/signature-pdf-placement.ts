export interface NormalizedSignaturePlacement {
  centerX: number;
  centerY: number;
  widthRatio: number;
  imageWidth: number;
  imageHeight: number;
  pageWidth: number;
  pageHeight: number;
}

export interface PdfImagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Converts top-left normalized preview coordinates to PDF bottom-left points. */
export function toPdfImagePlacement(input: NormalizedSignaturePlacement): PdfImagePlacement {
  const values = Object.values(input);
  if (values.some((value) => !Number.isFinite(value)) ||
      input.imageWidth <= 0 || input.imageHeight <= 0 ||
      input.pageWidth <= 0 || input.pageHeight <= 0 ||
      input.widthRatio <= 0 || input.widthRatio > 1 ||
      input.centerX < 0 || input.centerX > 1 ||
      input.centerY < 0 || input.centerY > 1) {
    throw new Error("Invalid page or signature placement dimensions.");
  }
  const width = input.widthRatio * input.pageWidth;
  const height = width * input.imageHeight / input.imageWidth;
  return {
    x: input.centerX * input.pageWidth - width / 2,
    y: input.pageHeight - input.centerY * input.pageHeight - height / 2,
    width,
    height,
  };
}
