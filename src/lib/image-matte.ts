export interface MatteRefinementOptions {
  radius?: number;
  edgeStrength?: number;
  defringeStrength?: number;
}

/**
 * Refines semi-transparent edge pixels with a color-guided neighborhood filter.
 * It keeps the model's opaque/transparent decisions and only smooths the transition
 * band; edge RGB is decontaminated toward the nearest confident foreground pixel.
 */
export function refineMatte(
  source: Uint8ClampedArray,
  cutout: Uint8ClampedArray,
  width: number,
  height: number,
  options: MatteRefinementOptions = {},
): Uint8ClampedArray {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("Invalid matte dimensions.");
  }
  const expected = width * height * 4;
  if (source.length !== expected || cutout.length !== expected) {
    throw new Error("Source and cutout buffers must match the image dimensions.");
  }

  const radius = Math.max(1, Math.min(4, Math.round(options.radius ?? 2)));
  const edgeStrength = Math.max(0, Math.min(1, options.edgeStrength ?? 0.35));
  const defringeStrength = Math.max(0, Math.min(1, options.defringeStrength ?? 0.7));
  const output = new Uint8ClampedArray(cutout);
  const alpha = new Uint8Array(width * height);
  for (let pixel = 0; pixel < alpha.length; pixel += 1) alpha[pixel] = cutout[pixel * 4 + 3];

  const colorSigma = 42;
  const spatialSigma = Math.max(1, radius * 0.8);
  const colorScale = 2 * colorSigma * colorSigma;
  const spatialScale = 2 * spatialSigma * spatialSigma;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const index = pixel * 4;
      const currentAlpha = alpha[pixel];
      if (currentAlpha === 0 || currentAlpha === 255) continue;

      let weightedAlpha = 0;
      let weightTotal = 0;
      const left = Math.max(0, x - radius);
      const right = Math.min(width - 1, x + radius);
      const top = Math.max(0, y - radius);
      const bottom = Math.min(height - 1, y + radius);
      for (let ny = top; ny <= bottom; ny += 1) {
        for (let nx = left; nx <= right; nx += 1) {
          const neighbor = ny * width + nx;
          const neighborIndex = neighbor * 4;
          const dr = source[index] - source[neighborIndex];
          const dg = source[index + 1] - source[neighborIndex + 1];
          const db = source[index + 2] - source[neighborIndex + 2];
          const colorDistance = dr * dr + dg * dg + db * db;
          const dx = nx - x;
          const dy = ny - y;
          const spatialDistance = dx * dx + dy * dy;
          const weight = Math.exp(-colorDistance / colorScale - spatialDistance / spatialScale);
          weightedAlpha += alpha[neighbor] * weight;
          weightTotal += weight;
        }
      }
      if (weightTotal > 0 && edgeStrength > 0) {
        const smoothed = weightedAlpha / weightTotal;
        output[index + 3] = Math.round(currentAlpha * (1 - edgeStrength) + smoothed * edgeStrength);
      }

      if (defringeStrength > 0 && currentAlpha < 245) {
        let nearest = -1;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (let ny = top; ny <= bottom; ny += 1) {
          for (let nx = left; nx <= right; nx += 1) {
            const neighbor = ny * width + nx;
            if (alpha[neighbor] < 240) continue;
            const distance = (nx - x) * (nx - x) + (ny - y) * (ny - y);
            if (distance < nearestDistance) {
              nearest = neighbor;
              nearestDistance = distance;
            }
          }
        }
        if (nearest >= 0) {
          const foregroundIndex = nearest * 4;
          const blend = defringeStrength * (1 - currentAlpha / 255);
          output[index] = Math.round(output[index] * (1 - blend) + cutout[foregroundIndex] * blend);
          output[index + 1] = Math.round(output[index + 1] * (1 - blend) + cutout[foregroundIndex + 1] * blend);
          output[index + 2] = Math.round(output[index + 2] * (1 - blend) + cutout[foregroundIndex + 2] * blend);
        }
      }
    }
  }
  return output;
}

/** Composites an RGBA cutout over a solid background without mutating the source. */
export function compositeMatte(
  cutout: Uint8ClampedArray,
  color: readonly [number, number, number],
): Uint8ClampedArray {
  if (cutout.length % 4 !== 0) throw new Error("Invalid RGBA buffer.");
  const output = new Uint8ClampedArray(cutout.length);
  for (let index = 0; index < cutout.length; index += 4) {
    const alpha = cutout[index + 3] / 255;
    output[index] = Math.round(cutout[index] * alpha + color[0] * (1 - alpha));
    output[index + 1] = Math.round(cutout[index + 1] * alpha + color[1] * (1 - alpha));
    output[index + 2] = Math.round(cutout[index + 2] * alpha + color[2] * (1 - alpha));
    output[index + 3] = 255;
  }
  return output;
}
