import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "../components/link-preview-card.css";

function resolveMetadataBase(): URL | undefined {
  const candidate = process.env.NEXT_PUBLIC_APP_URL
    ?? process.env.VERCEL_PROJECT_PRODUCTION_URL
    ?? process.env.VERCEL_URL;
  if (!candidate) return undefined;
  try {
    const hasScheme = candidate.startsWith("https://") || candidate.startsWith("http://");
    const parsed = new URL(hasScheme ? candidate : `https://${candidate}`);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return undefined;
    parsed.pathname = "/";
    return parsed;
  } catch {
    return undefined;
  }
}

const PACTORA_SOCIAL_IMAGE = "/opengraph-image";

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "PACTORA — One platform. Every operation.",
    template: "%s · PACTORA",
  },
  description:
    "Documents, commercial operations and agreements in one secure workspace.",
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "PACTORA",
    title: "PACTORA — One platform. Every operation.",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    images: [{
      url: PACTORA_SOCIAL_IMAGE,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: "PACTORA — One platform. Every operation.",
    }],
  },
  twitter: {
    card: "summary_large_image",
    title: "PACTORA — One platform. Every operation.",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    images: [PACTORA_SOCIAL_IMAGE],
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="fr">
      <head>
        <script
          id="pactora-theme-preference"
          dangerouslySetInnerHTML={{
            __html: `try { const saved = localStorage.getItem("pactora-theme"); const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; document.documentElement.dataset.theme = saved === "dark" || saved === "light" ? saved : system; } catch { document.documentElement.dataset.theme = "light"; }`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
