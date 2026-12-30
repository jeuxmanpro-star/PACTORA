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
import "./workspace-loading.css";
import "./pactora-accessibility.css";
import "./pactora-brand-unification.css";
import "./recovery-ui.css";
import "./demo-accessibility.css";
import { PactoraMotionProvider, PactoraSplash } from "@/components/motion";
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
    "Centralisez devis, factures, paiements, trésorerie, achats, contrats et documents dans une plateforme de gestion sécurisée pour entreprises et équipes.",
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
            __html: `try {
              const savedTheme = localStorage.getItem("pactora-theme");
              const systemTheme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
              document.documentElement.dataset.theme =
                savedTheme === "dark" || savedTheme === "light" ? savedTheme : systemTheme;

              const savedMotion = localStorage.getItem("pactora-motion");
              document.documentElement.dataset.motion =
                savedMotion === "full" || savedMotion === "reduced" ? savedMotion : "system";
            } catch {
              document.documentElement.dataset.theme = "light";
              document.documentElement.dataset.motion = "system";
            }`,
          }}
        />
      </head>
      <body><ServiceWorkerRegistration /><PactoraMotionProvider>{children}<PactoraSplash /></PactoraMotionProvider></body>
    </html>
  );
}
