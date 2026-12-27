export type DocumentTemplateLayoutField = {
  position?: { x?: number; y?: number };
  width?: number;
  height?: number;
};

export type DocumentTemplateBlockPosition = { x: number; y: number };

export function findFreeDocumentBlockPosition(
  fields: readonly DocumentTemplateLayoutField[],
  width: number,
  height: number,
  bounds: { left?: number; top?: number; right?: number; bottom?: number; step?: number } = {},
): DocumentTemplateBlockPosition | null {
  const left = bounds.left ?? 12;
  const top = bounds.top ?? 72;
  const right = bounds.right ?? 198;
  const bottom = bounds.bottom ?? 270;
  const step = bounds.step ?? 5;
  if (![left, top, right, bottom, step, width, height].every(Number.isFinite) ||
      step <= 0 || width <= 0 || height <= 0 || left >= right || top >= bottom ||
      width > right - left || height > bottom - top) return null;

  const occupied = fields.map((field) => {
    const x = Number(field.position?.x ?? 0);
    const y = Number(field.position?.y ?? 0);
    return {
      x, y,
      width: Number(field.width ?? 0),
      height: Number(field.height ?? 0),
    };
  }).filter((field) =>
    Number.isFinite(field.x) && Number.isFinite(field.y) &&
    Number.isFinite(field.width) && Number.isFinite(field.height) &&
    field.width > 0 && field.height > 0,
  );

  for (let y = top; y + height <= bottom; y += step) {
    for (let x = left; x + width <= right; x += step) {
      const overlaps = occupied.some((field) =>
        x < field.x + field.width + 2 && x + width + 2 > field.x &&
        y < field.y + field.height + 2 && y + height + 2 > field.y,
      );
      if (!overlaps) return { x, y };
    }
  }
  return null;
}
