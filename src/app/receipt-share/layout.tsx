import type { ReactNode } from "react";

export const metadata = {
  title: "Reçu partagé | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ReceiptShareLayout({ children }: { children: ReactNode }) {
  return children;
}
