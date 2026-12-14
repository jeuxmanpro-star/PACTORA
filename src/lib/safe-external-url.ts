const MAX_EXTERNAL_URL_LENGTH = 2048;

export function safeExternalHttpUrl(value: string): string | null {
  if (!value || value.length > MAX_EXTERNAL_URL_LENGTH) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname || url.username || url.password) return null;
    if (url.port && !((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443"))) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}
