/** Accept only same-origin, root-relative paths for navigation from stored content. */
export function safeNotificationHref(value: string, organizationId: string): string {
  const fallback = `/app/${encodeURIComponent(organizationId)}/notifications`;
  try {
    const target = new URL(value, "https://pactora.invalid");
    if (!value.startsWith("/") || target.origin !== "https://pactora.invalid") return fallback;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
}
