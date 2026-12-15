import type { Metadata } from "next";
import type { ReactNode } from "react";
import { resolvePublicMetadataBase } from "@/lib/metadata-base";
import "./globals.css";
import "../components/link-preview-card.css";

const metadataCandidates = process.env.VERCEL_ENV === "production"
  ? [
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
      process.env.VERCEL_URL,
    ]
  : [
      process.env.NEXT_PUBLIC_APP_URL,
      process.env.VERCEL_BRANCH_URL,
      process.env.VERCEL_URL,
      process.env.VERCEL_PROJECT_PRODUCTION_URL,
    ];

const metadataBase = resolvePublicMetadataBase(
  metadataCandidates,
  process.env.NODE_ENV === "production" ? "production" : "development",
);

const PACTORA_SOCIAL_IMAGE = "/brand/pactora-social-preview.webp";

export const metadata: Metadata = {
  metadataBase,
  title: {
    default: "PACTORA — One platform. Every operation.",
    template: "%s · PACTORA",
  },
  description:
    "Documents, commercial operations and agreements in one secure workspace.",
  openGraph: {
    type: "website",
    url: "/",
    locale: "fr_FR",
    siteName: "PACTORA",
    title: "PACTORA — One platform. Every operation.",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    images: [{
      url: PACTORA_SOCIAL_IMAGE,
      width: 1200,
      height: 630,
      type: "image/webp",
      alt: "PACTORA — One platform. Every operation.",
    }],
  },
  twitter: {
    card: "summary_large_image",
    title: "PACTORA — One platform. Every operation.",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
    images: [{ url: PACTORA_SOCIAL_IMAGE, alt: "PACTORA — One platform. Every operation." }],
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
