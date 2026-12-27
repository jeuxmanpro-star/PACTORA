"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { formatMinorAmount } from "@/lib/money";
import { redeemCommercialVoucherAction } from "./actions";
import styles from "./voucher-register.module.css";

type Voucher = {
  id: string; voucher_number: string; kind: string; code_hint: string; currency: string;
  value_mode: string; value_minor: number | string; percent_basis_points: number | null;
  balance_minor: number | string; minimum_purchase_minor: number | string; valid_from: string;
  valid_until: string | null; max_redemptions: number | null; redemption_count: number;
  status: string; recipient_name: string | null; created_at: string;
};
type Redemption = {
  id: string; voucher_id: string; source_reference: string; currency: string;
  discount_minor: number | string; redeemed_at: string;
};
const labels: Record<string, string> = {
  purchase_voucher: "Bon d’achat", gift_voucher: "Bon cadeau", discount_coupon: "Coupon",
  active: "Actif", suspended: "Suspendu", exhausted: "Épuisé", expired: "Expiré", cancelled: "Annulé",
};

export function VoucherRegister({ organizationId, vouchers, redemptions, canRedeem }: {
  organizationId: string; vouchers: Voucher[]; redemptions: Redemption[]; canRedeem: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [code, setCode] = useState("");
  const [currency, setCurrency] = useState("XOF");
  const [subtotal, setSubtotal] = useState("");
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    startTransition(async () => {
      const result = await redeemCommercialVoucherAction({
        organizationId, code: code.trim().toUpperCase(), currency,
        eligibleSubtotal: subtotal, sourceReference: reference.trim(),
      });
      if ("error" in result) {
        setMessage({ error: true, text: result.error });
        return;
      }
      const amount = formatMinorAmount(result.discountMinor, currency);
      const balance = result.remainingBalanceMinor === null
        ? ""
        : ` · Solde restant : ${formatMinorAmount(result.remainingBalanceMinor, currency)}`;
      setMessage({ error: false, text: `${result.idempotent ? "Cette vente avait déjà été enregistrée." : "Bon consommé."} Réduction : ${amount}${balance}` });
      router.refresh();
    });
  }

  return <div className={styles.root}>
    <section className={styles.panel}>
      <div className={styles.heading}><div><p className={styles.eyebrow}>PACTORA · COMMERCE</p><h2>Registre des bons</h2><p>Les codes restent confidentiels : seul leur suffixe apparaît dans le registre.</p></div><span className={styles.count}>{vouchers.length} bon(s)</span></div>
      {vouchers.length === 0 ? <div className={styles.empty}>Aucun bon émis pour le moment. Créez un bon dans le Studio « Reçus, tickets & bons ».</div> :
        <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Référence</th><th>Type</th><th>Code</th><th>Valeur / solde</th><th>Utilisations</th><th>Validité</th><th>État</th></tr></thead>
          <tbody>{vouchers.map((voucher) => <tr key={voucher.id}>
            <td><strong>{voucher.voucher_number}</strong>{voucher.recipient_name && <small>{voucher.recipient_name}</small>}</td>
            <td>{labels[voucher.kind] ?? voucher.kind}</td>
            <td>•••• {voucher.code_hint}</td>
            <td>{voucher.value_mode === "percent"
              ? `${((voucher.percent_basis_points ?? 0) / 100).toLocaleString("fr-FR")}%`
              : formatMinorAmount(voucher.value_mode === "stored_value" ? voucher.balance_minor : voucher.value_minor, voucher.currency)}
              {voucher.value_mode === "stored_value" && <small>Solde actuel</small>}
            </td>
            <td>{voucher.redemption_count}{voucher.max_redemptions ? ` / ${voucher.max_redemptions}` : " / ∞"}</td>
            <td>{voucher.valid_until ? `Jusqu’au ${new Date(`${voucher.valid_until}T00:00:00`).toLocaleDateString("fr-FR")}` : "Sans échéance"}</td>
            <td><span className={voucher.status === "active" ? styles.active : styles.status}>{labels[voucher.status] ?? voucher.status}</span></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    {canRedeem && <section className={styles.panel}>
      <div className={styles.heading}><div><p className={styles.eyebrow}>CAISSE · CONTRÔLE</p><h2>Consommer un bon</h2><p>Vérifiez le code et enregistrez son utilisation avec une référence de vente unique.</p></div></div>
      <form className={styles.form} onSubmit={redeem}>
        <label>Code du bon<input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} autoComplete="off" required maxLength={64} placeholder="PACTORA-…" /></label>
        <label>Devise<select value={currency} onChange={(event) => setCurrency(event.target.value)}><option>XOF</option><option>XAF</option><option>EUR</option><option>USD</option><option>GHS</option><option>GNF</option><option>NGN</option><option>CDF</option></select></label>
        <label>Sous-total éligible<input value={subtotal} onChange={(event) => setSubtotal(event.target.value)} inputMode="decimal" required placeholder="Ex. 12500" /></label>
        <label>Référence de vente / caisse<input value={reference} onChange={(event) => setReference(event.target.value)} required minLength={3} maxLength={160} placeholder="Ex. VTE-2026-00042" /></label>
        <button type="submit" disabled={isPending}>{isPending ? "Vérification…" : "Vérifier et consommer"}</button>
      </form>
      {message && <p className={message.error ? styles.error : styles.success} role={message.error ? "alert" : "status"}>{message.text}</p>}
      <p className={styles.note}>Le registre conserve une preuve d’utilisation idempotente. Cette opération ne modifie pas automatiquement une facture ni une écriture comptable : la remise doit aussi être prise en compte dans le parcours de vente correspondant.</p>
    </section>}

    <section className={styles.panel}>
      <div className={styles.heading}><div><p className={styles.eyebrow}>HISTORIQUE</p><h2>Dernières utilisations</h2></div><span className={styles.count}>{redemptions.length}</span></div>
      {redemptions.length === 0 ? <div className={styles.empty}>Aucune utilisation enregistrée.</div> :
        <div className={styles.tableWrap}><table className={styles.table}>
          <thead><tr><th>Référence de vente</th><th>Montant appliqué</th><th>Date</th></tr></thead>
          <tbody>{redemptions.map((redemption) => <tr key={redemption.id}>
            <td>{redemption.source_reference}</td>
            <td>{formatMinorAmount(redemption.discount_minor, redemption.currency)}</td>
            <td>{new Date(redemption.redeemed_at).toLocaleString("fr-FR")}</td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </div>;
}
