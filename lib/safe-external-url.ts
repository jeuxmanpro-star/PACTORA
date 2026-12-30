/**
 * Validate external destinations before rendering a browser navigation target.
 * Keep this aligned with normalizePreviewUrl() on the server: the browser
 * fallback must never be more permissive than the preview-fetch endpoint.
 */
export function safeExternalHttpUrl(value: string): string | null {
  if (!value || value.length > 2048) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (url.port && !((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443"))) {
      return null;
    }

    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!hostname || hostname.startsWith("[") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)) return null;
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".test") ||
      hostname.endsWith(".invalid") ||
      hostname.endsWith(".example") ||
      hostname.endsWith(".onion")
    ) return null;

    url.hostname = hostname;
    return url.toString();
  } catch {
    return null;
  }
}
