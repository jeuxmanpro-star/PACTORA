import type { MetadataRoute } from "next";

/** Installable PACTORA workspace. Private financial/document data is deliberately not service-worker cached. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PACTORA — One platform. Every operation.",
    short_name: "PACTORA",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    lang: "fr",
    dir: "ltr",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#FBFBFA",
    theme_color: "#FBFBFA",
    categories: ["business", "productivity", "finance"],
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
