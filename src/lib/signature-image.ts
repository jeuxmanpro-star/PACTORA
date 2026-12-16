export interface SignatureCleanupOptions {
  threshold?: number;
  softness?: number;
  inkColor?: readonly [number, number, number];
}

export interface SignatureCleanupResult {
  pixels: Uint8ClampedArray;
  inkPixels: number;
}

/** Removes a mostly uniform paper background while retaining antialiased ink. */
export function removeSignaturePaper(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  options: SignatureCleanupOptions = {},
): SignatureCleanupResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error("Signature image dimensions must be positive integers.");
  }
  if (source.length !== width * height * 4) {
    throw new Error("Signature image pixel buffer does not match its dimensions.");
  }

  const threshold = Math.max(0, Math.min(180, options.threshold ?? 22));
  const softness = Math.max(1, Math.min(100, options.softness ?? 34));
  const ink = options.inkColor ?? [24, 25, 24];
  const borderLuminance: number[] = [];
  const stride = Math.max(1, Math.floor(Math.max(width, height) / 256));
  const luminanceAt = (offset: number) =>
    0.2126 * source[offset] + 0.7152 * source[offset + 1] + 0.0722 * source[offset + 2];

  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      if (x !== 0 && y !== 0 && x < width - 1 && y < height - 1) continue;
      const offset = (y * width + x) * 4;
      if (source[offset + 3] > 8) borderLuminance.push(luminanceAt(offset));
    }
  }
  if (!borderLuminance.length) {
    // Transparent canvases may have no opaque border to sample. Preserve the
    // source rather than guessing a background and accidentally erasing ink.
    const preserved = new Uint8ClampedArray(source);
    let visiblePixels = 0;
    for (let i = 3; i < preserved.length; i += 4) if (preserved[i] > 8) visiblePixels++;
    return { pixels: preserved, inkPixels: visiblePixels };
  }
  borderLuminance.sort((a, b) => a - b);
  const paper = borderLuminance[Math.floor(borderLuminance.length * 0.75)];
  const output = new Uint8ClampedArray(source.length);
  let inkPixels = 0;

  for (let i = 0; i < source.length; i += 4) {
    const originalAlpha = source[i + 3] / 255;
    const darkness = paper - luminanceAt(i);
    const alpha = Math.max(0, Math.min(1, (darkness - threshold) / softness)) * originalAlpha;
    if (alpha > 0.025) inkPixels++;
    output[i] = ink[0];
    output[i + 1] = ink[1];
    output[i + 2] = ink[2];
    output[i + 3] = Math.round(alpha * 255);
  }
  return { pixels: output, inkPixels };
}
