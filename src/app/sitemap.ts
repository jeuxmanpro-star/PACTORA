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

/** Only public discovery pages belong here; authenticated workspaces are excluded. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getPublicOrigin();
  const lastModified = new Date();

  return [
    {
      url: origin,
      lastModified,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${origin}/demo`,
      lastModified,
      changeFrequency: "monthly",
      priority: 0.7,
    },
  ];
}
