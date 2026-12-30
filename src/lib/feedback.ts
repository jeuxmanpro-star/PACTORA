export const feedbackCategories = ["bug", "idea", "usability", "other"] as const;
export type FeedbackCategory = (typeof feedbackCategories)[number];
export const feedbackStatuses = ["new", "reviewing", "resolved", "closed"] as const;
export type FeedbackStatus = (typeof feedbackStatuses)[number];
export type FeedbackSubmission = { category: FeedbackCategory; rating: number; message: string; pagePath: string | null };

export type BoundedRequestTextResult =
  | { kind: "ok"; text: string }
  | { kind: "too_large" }
  | { kind: "invalid" };

/**
 * Read an untrusted request body with a byte ceiling.
 * A post-read length check is not sufficient: it still buffers the full payload.
 */
export async function readBoundedRequestText(request: Request, maxBytes: number): Promise<BoundedRequestTextResult> {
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
    return { kind: "ok", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { kind: "invalid" };
  }
}

export function parseFeedbackSubmission(value: unknown): FeedbackSubmission | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.category !== "string" || !feedbackCategories.includes(input.category as FeedbackCategory)) return null;
  if (typeof input.rating !== "number" || !Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) return null;
  if (typeof input.message !== "string") return null;
  const message = input.message.trim();
  if (message.length < 10 || message.length > 3_000) return null;
  const rawPath = typeof input.pagePath === "string" ? input.pagePath.trim() : "";
  const pagePath = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath.slice(0, 300) : null;
  return { category: input.category as FeedbackCategory, rating: input.rating, message, pagePath };
}

export function parseFeedbackStatusChange(value: unknown): FeedbackStatus | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const status = (value as Record<string, unknown>).status;
  return typeof status === "string" && feedbackStatuses.includes(status as FeedbackStatus)
    ? status as FeedbackStatus
    : null;
}
