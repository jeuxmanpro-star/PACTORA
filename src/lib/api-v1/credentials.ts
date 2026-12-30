const bearerPattern = /^Bearer (pact_live_[A-Za-z0-9_-]{32,})$/;

/** Parse a single PACTORA live API key from a strict Bearer header. */
export function extractApiV1Secret(request: Request): string | null {
  return (request.headers.get("authorization") || "").match(bearerPattern)?.[1] ?? null;
}
