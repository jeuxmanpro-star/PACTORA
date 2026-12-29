import type { Metadata, Viewport } from "next";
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
import "./workspace-visual-refresh.css";
import "./workspace-experience.css";
import "./home-institutional.css";
import "./pactora-brand-unification.css";
import "./recovery-ui.css";
import "./workspace-dashboard-finish.css";
import { PactoraMotionProvider } from "@/components/motion";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { getPublicBaseUrl } from "@/lib/site-url";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FBFBFA" },
    { media: "(prefers-color-scheme: dark)", color: "#17191D" },
  ],
  viewportFit: "cover",
};

export const metadata: Metadata = {
  metadataBase: getPublicBaseUrl(),
  applicationName: "PACTORA",
  appleWebApp: {
    capable: true,
    title: "PACTORA",
    statusBarStyle: "black-translucent",
  },
  title: {
    default: "PACTORA — Gestion d’entreprise, facturation et documents",
    template: "%s · PACTORA",
  },
  description:
    "PACTORA réunit documents, devis, factures, trésorerie, contrats et collaboration dans un espace de travail sécurisé pour les organisations.",
  keywords: [
    "PACTORA",
    "gestion d’entreprise",
    "facturation",
    "devis et factures",
    "gestion documentaire",
    "trésorerie",
    "gestion des contrats",
    "collaboration d’équipe",
    "Burkina Faso",
    "Afrique francophone",
  ],
  category: "business",
  creator: "PACTORA",
  publisher: "PACTORA",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "fr_BF",
    siteName: "PACTORA",
    title: "PACTORA — Gestion d’entreprise, facturation et documents",
    description:
      "Documents, facturation, trésorerie, contrats et collaboration réunis dans un espace de travail sécurisé.",
  },
  twitter: {
    card: "summary_large_image",
    title: "PACTORA — Gestion d’entreprise, facturation et documents",
    description:
      "Documents, facturation, trésorerie, contrats et collaboration réunis dans un espace de travail sécurisé.",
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
