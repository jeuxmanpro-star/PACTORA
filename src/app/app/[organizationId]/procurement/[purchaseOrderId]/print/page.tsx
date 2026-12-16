import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatMinorAmount } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PurchaseOrderPrintButton } from "./print-button";
import styles from "./print.module.css";

export const dynamic = "force-dynamic";

function dateLabel(value: string | null) {
  if (!value) return "Non renseignée";
  const parsed = new Date(value + (value.length === 10 ? "T12:00:00" : ""));
  return Number.isNaN(parsed.getTime()) ? "Non renseignée" : new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(parsed);
}

export default async function PurchaseOrderPrintPage({
  params,
}: {
  params: Promise<{ organizationId: string; purchaseOrderId: string }>;
}) {
  const { organizationId, purchaseOrderId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();

  const [{ data: order }, { data: organization }] = await Promise.all([
    supabase.from("purchase_orders")
      .select("id,organization_id,supplier_contact_id,order_number,description,status,currency,issue_date,expected_date,subtotal_minor,tax_minor,total_minor,notes,approved_at,issued_at")
      .eq("id", purchaseOrderId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("organizations")
      .select("name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code")
      .eq("id", organizationId).maybeSingle(),
  ]);
  if (!order || !organization || !["issued", "partially_received", "received"].includes(order.status)) notFound();

  const [{ data: supplier }, { data: lines, error: linesError }] = await Promise.all([
    supabase.from("business_contacts").select("display_name")
      .eq("id", order.supplier_contact_id).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("purchase_order_lines")
      .select("id,position,description,quantity,unit_price_minor,tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor")
      .eq("purchase_order_id", purchaseOrderId).eq("organization_id", organizationId).order("position"),
  ]);
  if (!supplier || linesError || !lines?.length) notFound();
  const statusLabel = order.status === "received" ? "RÉCEPTIONNÉ" : order.status === "partially_received" ? "PARTIELLEMENT RÉCEPTIONNÉ" : "ÉMIS";

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <Link href={`/app/${organizationId}/procurement`}>← Retour aux achats</Link>
        <PurchaseOrderPrintButton />
      </div>
      <article className={styles.document}>
        <header className={styles.header}>
          <div>
            <p className={styles.brand}><span>P</span> PACTORA</p>
            <p className={styles.eyebrow}>BON DE COMMANDE</p>
            <h1>{order.order_number}</h1>
            <p className={styles.subtitle}>{order.description}</p>
          </div>
          <div className={styles.status}>
            <span>STATUT</span>
            <strong>{statusLabel}</strong>
            <small>Émis le {dateLabel(order.issued_at?.slice(0, 10) ?? null)}</small>
          </div>
        </header>

        <section className={styles.parties}>
          <div>
            <span className={styles.sectionLabel}>ACHETEUR</span>
            <h2>{organization.legal_name || organization.name}</h2>
            {organization.address_line1 && <p>{organization.address_line1}</p>}
            {organization.address_line2 && <p>{organization.address_line2}</p>}
            <p>{[organization.postal_code, organization.city, organization.region].filter(Boolean).join(" · ")}</p>
            {organization.country_code && <p>{organization.country_code}</p>}
            {organization.contact_email && <p>{organization.contact_email}</p>}
            {organization.contact_phone && <p>{organization.contact_phone}</p>}
          </div>
          <div>
            <span className={styles.sectionLabel}>FOURNISSEUR</span>
            <h2>{supplier.display_name}</h2>
          </div>
        </section>

        <section className={styles.metadata}>
          <div><span>Date de commande</span><strong>{dateLabel(order.issue_date)}</strong></div>
          <div><span>Livraison prévue</span><strong>{dateLabel(order.expected_date)}</strong></div>
          <div><span>Devise</span><strong>{order.currency}</strong></div>
          <div><span>Approbation</span><strong>{dateLabel(order.approved_at?.slice(0, 10) ?? null)}</strong></div>
        </section>

        <table className={styles.lines}>
          <thead><tr><th>#</th><th>Désignation</th><th>Quantité</th><th>Prix unitaire</th><th>Taxe</th><th className={styles.amount}>Total ligne</th></tr></thead>
          <tbody>{lines.map((line) => (
            <tr key={line.id}>
              <td>{line.position}</td>
              <td>{line.description}</td>
              <td>{Number(line.quantity).toLocaleString("fr-FR", { maximumFractionDigits: 3 })}</td>
              <td>{formatMinorAmount(BigInt(String(line.unit_price_minor)), order.currency)}</td>
              <td>{Number(line.tax_rate).toLocaleString("fr-FR", { maximumFractionDigits: 3 })}%</td>
              <td className={styles.amount}>{formatMinorAmount(BigInt(String(line.line_total_minor)), order.currency)}</td>
            </tr>
          ))}</tbody>
        </table>

        <section className={styles.totals}>
          <div><span>Sous-total</span><strong>{formatMinorAmount(BigInt(String(order.subtotal_minor)), order.currency)}</strong></div>
          <div><span>Taxes</span><strong>{formatMinorAmount(BigInt(String(order.tax_minor)), order.currency)}</strong></div>
          <div className={styles.grandTotal}><span>TOTAL À PAYER</span><strong>{formatMinorAmount(BigInt(String(order.total_minor)), order.currency)}</strong></div>
        </section>

        {order.notes && <section className={styles.notes}><span className={styles.sectionLabel}>CONDITIONS ET NOTES</span><p>{order.notes}</p></section>}
        <footer className={styles.footer}>
          <p>Ce bon de commande a été émis depuis l’espace sécurisé Pactora de l’organisation.</p>
          <p>Référence : {order.order_number} · Document généré le {new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date())}</p>
        </footer>
      </article>
    </main>
  );
}
