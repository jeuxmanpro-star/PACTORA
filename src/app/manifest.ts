import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PACTORA — One platform. Every operation.",
    short_name: "PACTORA",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    lang: "fr-FR",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#fbfbfa",
    theme_color: "#c9343a",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/pactora-192.svg", sizes: "192x192", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/pactora-512.svg", sizes: "512x512", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
