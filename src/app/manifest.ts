import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "PACTORA — One platform. Every operation.",
    short_name: "PACTORA",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    lang: "fr",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#F7F8FA",
    theme_color: "#F7F8FA",
    icons: [
      {
        src: "/brand/pactora-symbol.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
