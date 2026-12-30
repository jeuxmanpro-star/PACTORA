import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Atelier commercial — Devis, factures et avoirs",
  description:
    "Testez l’atelier commercial PACTORA : composez des devis, factures et avoirs, calculez les taxes et exportez vos exemples. Les données restent dans votre navigateur.",
  openGraph: {
    title: "Atelier commercial PACTORA",
    description:
      "Un atelier de démonstration pour créer et convertir des devis, factures et avoirs sans toucher à des données réelles.",
  },
};

export default function CommercialWorkshopLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
