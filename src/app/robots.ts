import type { MetadataRoute } from "next";

function getPublicOrigin(): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.VERCEL_PROJECT_PRODUCTION_URL ??
    process.env.VERCEL_URL ??
    "https://pactora-nine.vercel.app";

  try {
    const url = new URL(
      configured.startsWith("http://") || configured.startsWith("https://")
        ? configured
        : `https://${configured}`,
    );
    return url.origin;
  } catch {
    return "https://pactora-nine.vercel.app";
  }
}

/**
 * Crawling guidance only. Private routes remain protected by authentication,
 * authorization and no-store response headers; robots.txt is not access control.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = getPublicOrigin();

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app", "/api", "/auth", "/invite", "/sign", "/supplier", "/supplier-rfq", "/receipt-share", "/share"],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
