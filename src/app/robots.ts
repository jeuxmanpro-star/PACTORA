import type { MetadataRoute } from "next";
import { getPublicOrigin } from "@/lib/site-url";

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
