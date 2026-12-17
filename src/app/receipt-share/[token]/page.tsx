"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import styles from "./page.module.css";

type Receipt = {
  receipt_number: string;
  issue_date: string;
  amount_minor: number;
  currency: string;
  document_number: string;
  organization_name: string;
  payer_name: string;
  expires_at: string;
};

export default function PublicReceiptSharePage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch(`/api/public/receipt-shares/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Lien indisponible.");
        return result.receipt as Receipt;
      })
      .then((value) => { if (active) setReceipt(value); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Lien indisponible."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  if (loading) return <main className={styles.page}><p>Vérification du lien sécurisé…</p></main>;
  if (error || !receipt) return <main className={styles.page}><section className={styles.paper}>
    <h1>Lien indisponible</h1><p>{error || "Ce lien est invalide, révoqué ou expiré."}</p>
  </section></main>;

  return <main className={styles.page}>
    <section className={styles.paper}>
      <p className={styles.eyebrow}>DOCUMENT SÉCURISÉ · PACTORA</p>
      <h1>Reçu de paiement</h1>
      <p className={styles.organization}>{receipt.organization_name}</p>
      <dl>
        <div><dt>Numéro du reçu</dt><dd>{receipt.receipt_number}</dd></div>
        <div><dt>Client</dt><dd>{receipt.payer_name}</dd></div>
        <div><dt>Facture</dt><dd>{receipt.document_number}</dd></div>
        <div><dt>Date du paiement</dt><dd>{receipt.issue_date}</dd></div>
        <div><dt>Montant encaissé</dt><dd>{new Intl.NumberFormat("fr-FR", { style: "currency", currency: receipt.currency }).format(Number(receipt.amount_minor) / (10 ** new Intl.NumberFormat("fr-FR", { style: "currency", currency: receipt.currency }).resolvedOptions().maximumFractionDigits))}</dd></div>
      </dl>
      <a className={styles.download} href={`/api/public/receipt-shares/${encodeURIComponent(token)}/pdf`}>Télécharger le reçu PDF</a>
      <p className={styles.expiry}>Lien valable jusqu’au {new Date(receipt.expires_at).toLocaleString("fr-FR")}.</p>
    </section>
  </main>;
}
