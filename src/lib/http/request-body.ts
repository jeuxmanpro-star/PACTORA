export type BoundedJsonObjectResult =
  | { kind: "ok"; value: Record<string, unknown> }
  | { kind: "too_large" }
  | { kind: "invalid" };

/**
 * Parse an untrusted JSON object without buffering beyond maxBytes.
 * Content-Length is only an early hint; streamed bytes are always counted.
 */
export async function readBoundedJsonObject(
  request: Request,
  maxBytes: number,
): Promise<BoundedJsonObjectResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return { kind: "invalid" };

  const declaredLength = request.headers.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    return { kind: "too_large" };
  }

  const reader = request.body?.getReader();
  if (!reader) return { kind: "invalid" };
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { kind: "too_large" };
      }
      chunks.push(part.value);
    }
  } catch {
    return { kind: "invalid" };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { kind: "invalid" };
    return { kind: "ok", value: value as Record<string, unknown> };
  } catch {
    return { kind: "invalid" };
  }
}
