"use client";

import { useEffect, useState } from "react";
import styles from "./page.module.css";
import { formatMinorAmount } from "@/lib/money";

type Receipt = {
  receipt_number: string;
  issue_date: string;
  amount_minor: number | string;
  currency: string;
  document_number: string;
  organization_name: string;
  payer_name: string;
  expires_at: string;
};

export default function PublicReceiptSharePage() {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const fragmentToken = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!/^[A-Za-z0-9_-]{43}$/.test(fragmentToken)) {
      setError("Lien invalide ou expiré."); setLoading(false); return;
    }
    setToken(fragmentToken);
    let active = true;
    fetch("/api/public/receipt-shares/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: fragmentToken }),
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Lien indisponible.");
        return result.receipt as Receipt;
      })
      .then((value) => { if (active) setReceipt(value); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Lien indisponible."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function downloadPdf() {
    if (!token) return;
    setDownloading(true); setError("");
    try {
      const response = await fetch("/api/public/receipt-shares/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Téléchargement impossible.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${receipt?.receipt_number ?? "recu"}.pdf`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Téléchargement impossible.");
    } finally { setDownloading(false); }
  }

  if (loading) return <main className={styles.page}><p>Vérification du lien sécurisé…</p></main>;
  if (error && !receipt) return <main className={styles.page}><section className={styles.paper}>
    <h1>Lien indisponible</h1><p>{error}</p>
  </section></main>;

  return <main className={styles.page}>
    <section className={styles.paper}>
      <p className={styles.eyebrow}>DOCUMENT SÉCURISÉ · PACTORA</p>
      <h1>Reçu de paiement</h1>
      <p className={styles.organization}>{receipt?.organization_name}</p>
      <dl>
        <div><dt>Numéro du reçu</dt><dd>{receipt?.receipt_number}</dd></div>
        <div><dt>Client</dt><dd>{receipt?.payer_name}</dd></div>
        <div><dt>Facture</dt><dd>{receipt?.document_number}</dd></div>
        <div><dt>Date du paiement</dt><dd>{receipt?.issue_date}</dd></div>
        <div><dt>Montant encaissé</dt><dd>{receipt && formatMinorAmount(receipt.amount_minor, receipt.currency)}</dd></div>
      </dl>
      <button className={styles.download} type="button" onClick={downloadPdf} disabled={downloading}>
        {downloading ? "Préparation du PDF…" : "Télécharger le reçu PDF"}
      </button>
      {error && <p role="alert">{error}</p>}
      <p className={styles.expiry}>Lien valable jusqu’au {receipt && new Date(receipt.expires_at).toLocaleString("fr-FR")}.</p>
    </section>
  </main>;
}
