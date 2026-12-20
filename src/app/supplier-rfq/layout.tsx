import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Portail fournisseur | PACTORA",
  description: "Espace sécurisé de réponse aux consultations fournisseurs PACTORA.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SupplierRfqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
