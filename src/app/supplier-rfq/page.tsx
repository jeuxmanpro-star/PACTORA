"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import styles from "./page.module.css";
import { SupplierRfqPortalCollaboration } from "./supplier-rfq-portal-collaboration";

type PortalLine = { id: string; description: string; quantity: number | string; unit_of_measure?: string | null };
type Invitation = {
  rfq_number: string; title: string; description: string | null; currency: string;
  response_deadline: string | null; organization_name: string; supplier_name: string;
  expires_at: string; has_submitted_quote: boolean; lines: PortalLine[];
};

export default function SupplierRfqPortalPage() {
  const [token, setToken] = useState("");
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [reference, setReference] = useState("");
  const [deliveryDays, setDeliveryDays] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [prices, setPrices] = useState<Record<string, { price: string; tax: string }>>({});

  useEffect(() => {
    const value = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
      setError("Le lien d’invitation est incomplet ou invalide."); setLoading(false); return;
    }
    setToken(value);
    let active = true;
    fetch("/api/public/supplier-rfq/resolve", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: value }), cache: "no-store",
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Invitation indisponible.");
      return result.invitation as Invitation;
    }).then((data) => {
      if (!active) return;
      setInvitation(data);
      setPrices(Object.fromEntries(data.lines.map((line) => [line.id, { price: "", tax: "0" }])));
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Invitation indisponible.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const ready = useMemo(() => Boolean(invitation?.lines.length) &&
    invitation!.lines.every((line) => prices[line.id]?.price !== "" && Number.isFinite(Number(prices[line.id]?.price)) &&
      Number(prices[line.id]?.price) >= 0 && Number(prices[line.id]?.tax) >= 0 && Number(prices[line.id]?.tax) <= 100),
  [invitation, prices]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !token) return;
    setSending(true); setError("");
    try {
      const response = await fetch(invitation?.has_submitted_quote ? "/api/public/supplier-rfq/quote-revision" : "/api/public/supplier-rfq/submit", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          token, reference: reference.trim() || null,
          deliveryDays: deliveryDays === "" ? null : Number(deliveryDays),
          validUntil: validUntil || null, notes: notes.trim() || null,
          lines: invitation!.lines.map((line) => ({
            rfq_line_id: line.id, unit_price_minor: Number(prices[line.id].price),
            tax_rate: Number(prices[line.id].tax),
          })),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Envoi impossible.");
      setSubmitted(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "L’offre n’a pas pu être envoyée.");
    } finally { setSending(false); }
  }

  return <main className={styles.page}>
    <header className={styles.header}><Link href="/" className={styles.brand}><span className={styles.mark}>P</span> PACTORA</Link><span>Espace fournisseur sécurisé</span></header>
    {loading ? <section className={styles.panel}><p>Vérification de votre invitation…</p></section> :
      error && !invitation ? <section className={styles.panel}><p className={styles.eyebrow}>ACCÈS FOURNISSEUR</p><h1>Invitation indisponible</h1><p role="alert">{error}</p><Link href="/" className={styles.secondary}>Retour à PACTORA</Link></section> :
      submitted ? <section className={styles.panel}><p className={styles.eyebrow}>OFFRE TRANSMISE</p><h1>Merci, votre offre a été envoyée.</h1><p>Votre réponse a été enregistrée auprès de {invitation?.organization_name}. Vous pouvez continuer à échanger avec l’acheteur dans l’espace de collaboration ci-dessous.</p></section> :
      invitation && <section className={styles.panel}>
        <p className={styles.eyebrow}>{invitation.rfq_number} · CONSULTATION FOURNISSEUR</p>
        <h1>{invitation.title}</h1>
        <p className={styles.intro}>{invitation.organization_name} vous invite à transmettre une proposition commerciale.</p>
        <div className={styles.meta}><div><small>Fournisseur</small><strong>{invitation.supplier_name}</strong></div><div><small>Échéance</small><strong>{invitation.response_deadline ?? "Non précisée"}</strong></div><div><small>Devise</small><strong>{invitation.currency}</strong></div></div>
        {invitation.description && <p className={styles.description}>{invitation.description}</p>}
        <form onSubmit={submit}>
          <h2>{invitation.has_submitted_quote ? "Réviser votre proposition" : "Votre proposition"}</h2>
          <div className={styles.grid}>
            <label>Référence de votre devis<input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder="DEV-2026-001"/></label>
            <label>Délai de livraison (jours)<input type="number" min="0" max="3650" value={deliveryDays} onChange={(e) => setDeliveryDays(e.target.value)}/></label>
            <label>Offre valable jusqu’au<input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)}/></label>
          </div>
          <h2 className={styles.linesTitle}>Articles et prestations demandés</h2>
          <div className={styles.lines}>
            {invitation.lines.map((line) => <article key={line.id} className={styles.line}>
              <div><strong>{line.description}</strong><small>Quantité demandée : {Number(line.quantity).toLocaleString("fr-FR")}{line.unit_of_measure?" "+line.unit_of_measure:""}</small></div>
              <label>Prix unitaire (unité monétaire mineure)<input type="number" min="0" step="1" required value={prices[line.id]?.price ?? ""} onChange={(e) => setPrices((old) => ({ ...old, [line.id]: { ...old[line.id], price: e.target.value } }))}/></label>
              <label>Taxe (%)<input type="number" min="0" max="100" step="0.001" value={prices[line.id]?.tax ?? "0"} onChange={(e) => setPrices((old) => ({ ...old, [line.id]: { ...old[line.id], tax: e.target.value } }))}/></label>
            </article>)}
          </div>
          <label className={styles.notes}>Observations / conditions<textarea rows={4} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Précisions sur votre offre, disponibilité, conditions…"/></label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.submit} disabled={!ready || sending}>{sending ? "Transmission sécurisée…" : "Envoyer mon offre"}</button>
          <p className={styles.disclaimer}>L’envoi est définitif pour cette invitation. Vérifiez vos prix et conditions avant confirmation.</p>
        </form>
      </section>}
    {invitation && !error && <SupplierRfqPortalCollaboration token={token} />}
    <footer>PACTORA · Les informations de cette consultation sont confidentielles.</footer>
  </main>;
}
