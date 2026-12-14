import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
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