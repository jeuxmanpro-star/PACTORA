import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ApproveExpenseForm, RecordExpensePaymentForm } from "../expense-forms";

const statusLabels: Record<string,string> = { draft:"Brouillon",approved:"Approuvée",partially_paid:"Partiellement payée",paid:"Payée",void:"Annulée" };
const categoryLabels: Record<string,string> = { rent:"Loyer",utilities:"Eau et électricité",payroll:"Salaires",transport:"Transport",supplies:"Fournitures",equipment:"Équipement",marketing:"Marketing",telecom:"Télécommunications",taxes:"Taxes et impôts",insurance:"Assurance",maintenance:"Maintenance",professional_services:"Prestations professionnelles",other:"Autre" };
const methodLabels: Record<string,string> = { cash:"Espèces",bank_transfer:"Virement bancaire",mobile_money:"Mobile money",card:"Carte",cheque:"Chèque",other:"Autre" };

export default async function ExpenseDetailPage({ params }: { params: Promise<{ organizationId:string; expenseId:string }> }) {
  const { organizationId,expenseId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization },{ data: membership },{ data: expense,error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle(),
    supabase.from("expenses").select("id,expense_number,supplier_contact_id,category,description,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,notes,created_at,approved_at").eq("id",expenseId).eq("organization_id",organizationId).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") redirect("/app");
  if (error) notFound();
  if (!expense) notFound();

  const [{ data: lines },{ data: payments },{ data: supplier }] = await Promise.all([
    supabase.from("expense_lines").select("id,position,description,quantity,unit_price_minor,tax_rate,line_subtotal_minor,line_tax_minor,line_total_minor").eq("expense_id",expenseId).eq("organization_id",organizationId).order("position"),
    supabase.from("expense_payments").select("id,amount_minor,payment_date,method,reference,notes,created_at").eq("expense_id",expenseId).eq("organization_id",organizationId).order("payment_date",{ascending:false}),
    expense.supplier_contact_id ? supabase.from("business_contacts").select("id,display_name,email,phone").eq("id",expense.supplier_contact_id).eq("organization_id",organizationId).maybeSingle() : Promise.resolve({data:null}),
  ]);
  const paid = (payments ?? []).reduce((sum,item) => sum + BigInt(String(item.amount_minor)),0n);
  const total = BigInt(String(expense.total_minor));
  const balance = total - paid;
  const canManage = ["owner","admin","manager"].includes(membership.role);
  const canViewAudit = ["owner","admin"].includes(membership.role);
  const canCreatePayment = canManage && ["approved","partially_paid"].includes(expense.status);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="expenses" canViewAudit={canViewAudit} canManageTeam={canViewAudit}>
    <main className="workspace-content expense-page expense-detail-page">
      <div className="expense-backline"><Link href={"/app/" + organizationId + "/expenses"}>← Toutes les dépenses</Link><span className={"document-status status-" + expense.status}>{statusLabels[expense.status]}</span></div>
      <section className="workspace-intro expense-intro">
        <p className="eyebrow">DÉPENSE / {expense.expense_number}</p>
        <h1>{expense.description}</h1>
        <p>{categoryLabels[expense.category] ?? expense.category} · {supplier?.display_name ?? "Sans fournisseur"} · enregistrée le {new Date(expense.created_at).toLocaleDateString("fr-FR")}</p>
      </section>
      <section className="expense-detail-metrics">
        <article><span>Montant total</span><strong>{formatMinorAmount(total,expense.currency)}</strong></article>
        <article><span>Décaissé</span><strong>{formatMinorAmount(paid,expense.currency)}</strong></article>
        <article><span>Solde</span><strong>{formatMinorAmount(balance > 0n ? balance : 0n,expense.currency)}</strong></article>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">DÉTAIL FINANCIER</p><h2>Lignes de dépense</h2></div><span>{lines?.length ?? 0} ligne(s)</span></div>
        <div className="expense-line-table">
          <div className="expense-line-table-head"><span>Description</span><span>Qté</span><span>Prix unitaire</span><span>Taxe</span><span>Total</span></div>
          {(lines ?? []).map((line) => <div className="expense-line-table-row" key={line.id}><strong>{line.description}</strong><span>{line.quantity}</span><span>{formatMinorAmount(BigInt(String(line.unit_price_minor)),expense.currency)}</span><span>{line.tax_rate}%</span><strong>{formatMinorAmount(BigInt(String(line.line_total_minor)),expense.currency)}</strong></div>)}
        </div>
        <div className="expense-totals"><div><span>Sous-total</span><strong>{formatMinorAmount(BigInt(String(expense.subtotal_minor)),expense.currency)}</strong></div><div><span>Taxes</span><strong>{formatMinorAmount(BigInt(String(expense.tax_minor)),expense.currency)}</strong></div><div className="expense-grand-total"><span>Total</span><strong>{formatMinorAmount(total,expense.currency)}</strong></div></div>
        {expense.notes && <div className="expense-notes-block"><span>Notes internes</span><p>{expense.notes}</p></div>}
        <div className="expense-meta-grid"><div><span>Date de dépense</span><strong>{new Date(expense.issue_date + "T12:00:00").toLocaleDateString("fr-FR")}</strong></div><div><span>Échéance</span><strong>{expense.due_date ? new Date(expense.due_date + "T12:00:00").toLocaleDateString("fr-FR") : "Non définie"}</strong></div><div><span>Fournisseur</span><strong>{supplier?.display_name ?? "Non renseigné"}</strong><small>{supplier?.email ?? supplier?.phone ?? ""}</small></div><div><span>Approbation</span><strong>{expense.approved_at ? new Date(expense.approved_at).toLocaleString("fr-FR") : "En attente"}</strong></div></div>
      </section>
      {expense.status === "draft" && <section className="workspace-section expense-action-section"><div className="workspace-section-heading"><div><p className="eyebrow">VALIDATION</p><h2>Approbation de la dépense</h2></div></div>{canManage ? <><p className="expense-form-hint">L&apos;approbation verrouille les conditions financières. Toute modification ultérieure nécessite un processus correctif distinct.</p><ApproveExpenseForm organizationId={organizationId} expenseId={expenseId} /></> : <p className="team-governance-note">Votre rôle ne permet pas d&apos;approuver les dépenses. Un responsable doit effectuer cette action.</p>}</section>}
      <section className="workspace-section expense-action-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">TRÉSORERIE SORTANTE</p><h2>Journal des décaissements</h2></div><span>{payments?.length ?? 0} paiement(s)</span></div>
        {payments?.length ? <div className="expense-payment-ledger">{payments.map((payment) => <article key={payment.id}><div><strong>{methodLabels[payment.method] ?? payment.method}</strong><small>{new Date(payment.payment_date + "T12:00:00").toLocaleDateString("fr-FR")}{payment.reference ? " · Réf. " + payment.reference : ""}</small>{payment.notes && <small>{payment.notes}</small>}</div><strong>{formatMinorAmount(BigInt(String(payment.amount_minor)),expense.currency)}</strong></article>)}</div> : <div className="workspace-empty expense-ledger-empty"><h3>Aucun décaissement enregistré.</h3><p>Le journal conservera chaque paiement et permettra de rapprocher le solde.</p></div>}
        {canCreatePayment && balance > 0n ? <div className="expense-payment-entry"><div><p className="eyebrow">NOUVEAU DÉCAISSEMENT</p><h3>Régler tout ou partie du solde</h3><p>Reste à payer : <strong>{formatMinorAmount(balance,expense.currency)}</strong></p></div><RecordExpensePaymentForm organizationId={organizationId} expenseId={expenseId} currency={expense.currency} /></div> : expense.status === "draft" ? <p className="team-governance-note">La dépense doit être approuvée avant tout décaissement.</p> : expense.status === "paid" ? <p className="auth-success">Cette dépense est intégralement réglée.</p> : !canManage && ["approved","partially_paid"].includes(expense.status) ? <p className="team-governance-note">Votre rôle autorise la consultation du journal, mais pas l&apos;enregistrement des décaissements.</p> : null}
      </section>
      <p className="expense-integrity-note">Le journal des décaissements est append-only : les paiements enregistrés ne peuvent pas être modifiés ni supprimés. La base vérifie les soldes et sérialise les paiements concurrents.</p>
    </main>
  </WorkspaceShell>;
}
