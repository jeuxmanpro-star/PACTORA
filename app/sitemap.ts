import type { MetadataRoute } from "next";
import { getPublicOrigin } from "@/lib/site-url";

/** Only canonical, intentionally indexable marketing and demo destinations. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getPublicOrigin();

  return [
    { url: origin, changeFrequency: "weekly", priority: 1 },
    { url: `${origin}/demo`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${origin}/fonctionnalites`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${origin}/demo/atelier-commercial`, changeFrequency: "monthly", priority: 0.7 },
  ];
}
