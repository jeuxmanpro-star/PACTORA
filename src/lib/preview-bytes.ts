export class PreviewSizeLimitError extends Error {
  constructor() {
    super("Ce fichier dépasse la limite de prévisualisation autorisée.");
    this.name = "PreviewSizeLimitError";
  }
}

/**
 * Read a response incrementally and stop as soon as the preview budget is exceeded.
 * Content-Length is only an early hint; streamed bytes remain the source of truth.
 */
export async function readPreviewBytes(response: Response, maxBytes: number): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new Error("Limite de prévisualisation invalide.");
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new PreviewSizeLimitError();
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) throw new PreviewSizeLimitError();
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PreviewSizeLimitError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result.buffer;
}
