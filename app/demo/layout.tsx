import "@/app/demo-accessibility.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: {
    default: "Démonstration interactive",
    template: "%s · Démo PACTORA",
  },
  description:
    "Explorez PACTORA sans créer de compte : découvrez un espace de travail, la facturation, les contacts, les documents, les signatures et les contrats dans un environnement fictif.",
  robots: { index: true, follow: true },
  openGraph: {
    type: "website",
    locale: "fr_BF",
    title: "Démonstration interactive de PACTORA",
    description:
      "Découvrez les principaux espaces de PACTORA dans une démonstration interactive, sans compte et sans créer de données réelles.",
  },
};

export default function DemoLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
