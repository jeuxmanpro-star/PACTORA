import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ReceiptPrinter } from "../../documents/receipt-printer";
import { ReceiptShareControls } from "./share-controls";
import styles from "./receipt.module.css";

export const dynamic = "force-dynamic";

const methodLabels: Record<string, string> = {
  cash: "Espèces",
  bank_transfer: "Virement bancaire",
  mobile_money: "Mobile Money",
  card: "Carte",
  cheque: "Chèque",
  other: "Autre",
};

export default async function PaymentReceiptPage({ params }: {
  params: Promise<{ organizationId: string; receiptId: string }>;
}) {
  const { organizationId, receiptId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: receipt, error } = await supabase.from("payment_receipts")
    .select("id,organization_id,sales_document_id,sales_payment_id,receipt_number,issue_date,amount_minor,currency,payment_method,payment_reference,document_number,organization_name,payer_name,payer_email,payer_phone,payer_address,recorded_by,payment_recorded_at,issued_at")
    .eq("id", receiptId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !receipt) notFound();

  const { data: canShare } = await supabase.rpc("can_manage_org", { target_org_id: organizationId });
  const { data: shareLinks } = canShare
    ? await supabase.from("payment_receipt_share_links")
      .select("id,expires_at,revoked_at,access_count")
      .eq("organization_id", organizationId)
      .eq("receipt_id", receiptId)
      .order("created_at", { ascending: false })
      .limit(10)
    : { data: null };

  return <main className={styles.receiptPage}>
    <div className={styles.receiptActions}>
      <Link className={styles.receiptBack} href={`/app/${organizationId}/documents/${receipt.sales_document_id}`}>← Retour à la facture {receipt.document_number}</Link>
      <a className={styles.receiptDownload} href={`/api/organizations/${organizationId}/receipts/${receiptId}/pdf`}>Télécharger le PDF ↧</a>
    </div>
    <article id="payment-receipt-paper" className={styles.receiptPaper}>
      <header className={styles.receiptHeader}>
        <div className={styles.receiptBrand}>
          <strong>{receipt.organization_name}</strong>
          <span>Justificatif de paiement</span>
        </div>
        <div className={styles.receiptHeading}>
          <h1>REÇU</h1>
          <strong>{receipt.receipt_number}</strong>
        </div>
      </header>

      <div className={styles.receiptMeta}>
        <div><span>DATE DU PAIEMENT</span><strong>{receipt.issue_date}</strong></div>
        <div><span>FACTURE ASSOCIÉE</span><strong>{receipt.document_number}</strong></div>
      </div>

      <section className={styles.receiptParty}>
        <span>REÇU DE</span>
        <strong>{receipt.payer_name}</strong>
        {receipt.payer_email && <span>{receipt.payer_email}</span>}
        {receipt.payer_phone && <span>{receipt.payer_phone}</span>}
        {receipt.payer_address && <span>{receipt.payer_address}</span>}
      </section>

      <section className={styles.receiptAmount}>
        <span>MONTANT EFFECTIVEMENT ENCAISSÉ</span>
        <strong>{formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency)}</strong>
      </section>

      <section className={styles.receiptDetails}>
        <div><span>Mode de paiement</span><strong>{methodLabels[receipt.payment_method] ?? receipt.payment_method}</strong></div>
        <div><span>Référence de paiement</span><strong>{receipt.payment_reference ?? "Non renseignée"}</strong></div>
        <div><span>Numéro du reçu</span><strong>{receipt.receipt_number}</strong></div>
        <div><span>Enregistré le</span><strong>{new Date(receipt.payment_recorded_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</strong></div>
      </section>

      <p className={styles.receiptNote}>
        Ce reçu confirme uniquement l’encaissement du paiement indiqué. Il ne remplace pas la facture
        et ne modifie pas les autres paiements, avoirs ou remboursements éventuellement liés à celle-ci.
      </p>
      <footer className={styles.receiptFooter}>
        <span>{receipt.organization_name} · Document historique</span>
        <span>Émis le {new Date(receipt.issued_at).toLocaleDateString("fr-FR")}</span>
      </footer>
    </article>
    <ReceiptPrinter
      title={receipt.organization_name}
      subtitle={`Justificatif de paiement · ${receipt.payer_name}`}
      documentNumber={receipt.receipt_number}
      issueDate={receipt.issue_date}
      items={[{ label: `Encaissement de ${receipt.payer_name}`, amount: formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency) }]}
      subtotal={formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency)}
      tax="—"
      total={formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency)}
      summaryRows={[
        { label: "Montant encaissé", value: formatMinorAmount(BigInt(String(receipt.amount_minor)), receipt.currency), emphasis: true },
        { label: "Payeur", value: receipt.payer_name },
        { label: "Mode de paiement", value: methodLabels[receipt.payment_method] ?? receipt.payment_method },
        { label: "Référence", value: receipt.payment_reference ?? "—" },
        { label: "Facture", value: receipt.document_number },
      ]}
      footer={`Reçu émis par ${receipt.organization_name} · ${receipt.receipt_number}`}
    />
    {canShare && <ReceiptShareControls organizationId={organizationId} receiptId={receiptId} initialLinks={shareLinks ?? []} />}
  </main>;
}
