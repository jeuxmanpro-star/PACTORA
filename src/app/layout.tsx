import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/manrope/latin-400.css";
import "@fontsource/manrope/latin-500.css";
import "@fontsource/manrope/latin-600.css";
import "@fontsource/manrope/latin-700.css";
import "@fontsource/manrope/latin-800.css";
import "./globals.css";
import "./pactora-glass.css";
import "./pactora-motion.css";
import "./pactora-accessibility.css";
import "./image-editor-vendor.css";
import { PactoraMotionProvider } from "@/components/motion";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";

function resolveMetadataBase(): URL | undefined {
  const candidate = process.env.NEXT_PUBLIC_APP_URL
    ?? process.env.VERCEL_PROJECT_PRODUCTION_URL
    ?? process.env.VERCEL_URL;
  if (!candidate) return undefined;

  try {
    const hasScheme = candidate.startsWith("https://") || candidate.startsWith("http://");
    return new URL(hasScheme ? candidate : `https://${candidate}`);
  } catch {
    return undefined;
  }
}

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
  },
  twitter: {
    card: "summary_large_image",
    title: "PACTORA — One platform. Every operation.",
    description: "Documents, opérations commerciales et engagements dans un espace de travail sécurisé.",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script
          id="pactora-theme-preference"
          dangerouslySetInnerHTML={{
            __html: `try { const saved = localStorage.getItem("pactora-theme"); const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; document.documentElement.dataset.theme = saved === "dark" || saved === "light" ? saved : system; } catch { document.documentElement.dataset.theme = "light"; }`,
          }}
        />
      </head>
      <body><ServiceWorkerRegistration /><PactoraMotionProvider>{children}</PactoraMotionProvider></body>
    </html>
  );
}