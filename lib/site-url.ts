const FALLBACK_PUBLIC_ORIGIN = "https://pactora-nine.vercel.app";

/** Resolve one canonical origin for metadata, robots.txt and sitemap.xml. */
export function getPublicOrigin(): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    FALLBACK_PUBLIC_ORIGIN;

  try {
    const candidate =
      configured.startsWith("http://") || configured.startsWith("https://")
        ? configured
        : `https://${configured}`;
    return new URL(candidate).origin;
  } catch {
    return FALLBACK_PUBLIC_ORIGIN;
  }
}

export function getPublicBaseUrl(): URL {
  return new URL(getPublicOrigin());
}
