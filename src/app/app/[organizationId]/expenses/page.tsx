import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { CreateExpenseForm } from "./expense-forms";

const statusLabels: Record<string,string> = {
  draft: "Brouillon", approved: "Approuvée", partially_paid: "Partiellement payée", paid: "Payée", void: "Annulée",
};
const categoryLabels: Record<string,string> = {
  rent:"Loyer", utilities:"Eau et électricité", payroll:"Salaires", transport:"Transport",
  supplies:"Fournitures", equipment:"Équipement", marketing:"Marketing", telecom:"Télécommunications",
  taxes:"Taxes et impôts", insurance:"Assurance", maintenance:"Maintenance",
  professional_services:"Prestations professionnelles", other:"Autre",
};

export default async function ExpensesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }, { data: expenses, error }, { data: suppliers, error: supplierError }] = await Promise.all([
    supabase.from("organizations").select("id,name,currency_code").eq("id",organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle(),
    supabase.from("expenses").select("id,expense_number,category,description,status,issue_date,due_date,currency,subtotal_minor,tax_minor,total_minor,supplier_contact_id,created_at").eq("organization_id",organizationId).is("archived_at",null).order("issue_date",{ascending:false}),
    supabase.from("business_contacts").select("id,display_name").eq("organization_id",organizationId).in("kind",["supplier","both"]).is("archived_at",null).order("display_name"),
  ]);
  if (!organization || membership?.status !== "active") redirect("/app");
  const canViewAudit = ["owner","admin"].includes(membership.role);
  const canEdit = membership.role !== "viewer";
  const canManage = ["owner","admin","manager"].includes(membership.role);
  const rows = expenses ?? [];
  const supplierNames = new Map((suppliers ?? []).map((item) => [item.id,item.display_name]));
  const expenseIds = rows.map((item) => item.id);
  const { data: payments } = expenseIds.length
    ? await supabase.from("expense_payments").select("expense_id,amount_minor").eq("organization_id",organizationId).in("expense_id",expenseIds)
    : { data: [] as Array<{expense_id:string;amount_minor:number|string}> };
  const paidByExpense = new Map<string,bigint>();
  for (const payment of payments ?? []) paidByExpense.set(payment.expense_id,(paidByExpense.get(payment.expense_id) ?? 0n) + BigInt(String(payment.amount_minor)));
  const activeRows = rows.filter((item) => item.status !== "void");
  const total = activeRows.reduce((sum,item) => sum + BigInt(String(item.total_minor)),0n);
  const paid = activeRows.reduce((sum,item) => sum + (paidByExpense.get(item.id) ?? 0n),0n);
  const outstanding = activeRows.reduce((sum,item) => {
    if (!["approved","partially_paid"].includes(item.status)) return sum;
    const balance = BigInt(String(item.total_minor)) - (paidByExpense.get(item.id) ?? 0n);
    return sum + (balance > 0n ? balance : 0n);
  },0n);
  const drafts = rows.filter((item) => item.status === "draft").length;
  const unpaidCount = rows.filter((item) => ["approved","partially_paid"].includes(item.status)).length;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="expenses" canViewAudit={canViewAudit} canManageTeam={canViewAudit}>
    <main className="workspace-content expense-page">
      <section className="workspace-intro expense-intro">
        <p className="eyebrow">GESTION FINANCIÈRE / DÉCAISSEMENTS</p>
        <h1>Suivi des dépenses.</h1>
        <p>Centralisez les engagements fournisseurs, les validations et les sorties de trésorerie de votre organisation.</p>
      </section>
      <section className="expense-metrics" aria-label="Synthèse des dépenses">
        <article><span>Montant engagé · hors annulations</span><strong>{formatMinorAmount(total,organization.currency_code)}</strong><small>{activeRows.length} dépense(s) active(s)</small></article>
        <article><span>Décaissé</span><strong>{formatMinorAmount(paid,organization.currency_code)}</strong><small>Somme du journal des paiements sortants</small></article>
        <article><span>Reste à décaisser · approuvé</span><strong>{formatMinorAmount(outstanding,organization.currency_code)}</strong><small>{unpaidCount} dépense(s) en attente de règlement</small></article>
      </section>
      <section className="workspace-section expense-create-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Enregistrer une dépense</h2></div><span className="expense-draft-count">{drafts} brouillon(s)</span></div>
        {error ? <p className="auth-error">Impossible de charger les dépenses. Vérifiez les migrations et les politiques d'accès.</p> : canEdit ? <div className="workspace-create"><CreateExpenseForm organizationId={organizationId} currency={organization.currency_code} suppliers={suppliers ?? []} /></div> : <p className="team-governance-note">Votre rôle autorise la consultation, mais pas la création de dépenses.</p>}
        {supplierError && <p className="team-governance-note">La liste des fournisseurs n'a pas pu être chargée ; vous pouvez enregistrer une dépense sans fournisseur lié.</p>}
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE DES DÉPENSES</p><h2>Engagements et règlements</h2></div><span>{rows.length} entrée(s)</span></div>
        {error ? <p className="auth-error">Le registre est indisponible.</p> : rows.length ? <div className="expense-list">
          {rows.map((expense) => {
            const amountPaid = paidByExpense.get(expense.id) ?? 0n;
            const balance = BigInt(String(expense.total_minor)) - amountPaid;
            return <Link className="expense-list-row" href={"/app/" + organizationId + "/expenses/" + expense.id} key={expense.id}>
              <span className="expense-category-mark" aria-hidden="true">{categoryLabels[expense.category]?.slice(0,1) ?? "D"}</span>
              <span className="expense-row-main"><strong>{expense.description}</strong><small>{expense.expense_number} · {categoryLabels[expense.category] ?? expense.category} · {supplierNames.get(expense.supplier_contact_id ?? "") ?? "Sans fournisseur"}</small><small>Dépense du {new Date(expense.issue_date + "T12:00:00").toLocaleDateString("fr-FR")}{expense.due_date ? " · Échéance " + new Date(expense.due_date + "T12:00:00").toLocaleDateString("fr-FR") : ""}</small></span>
              <span className={"document-status status-" + expense.status}>{statusLabels[expense.status] ?? expense.status}</span>
              <span className="expense-row-amount"><strong>{formatMinorAmount(BigInt(String(expense.total_minor)),expense.currency)}</strong><small>{amountPaid > 0n ? "Décaissé : " + formatMinorAmount(amountPaid,expense.currency) : expense.status === "draft" ? "Non approuvée" : balance > 0n ? "À régler : " + formatMinorAmount(balance,expense.currency) : "Soldée"}</small></span>
              <span className="expense-row-arrow" aria-hidden="true">↗</span>
            </Link>;
          })}
        </div> : <div className="workspace-empty"><h3>Aucune dépense enregistrée.</h3><p>Créez un premier brouillon pour suivre un engagement, puis faites-le approuver avant tout décaissement.</p></div>}
      </section>
      <p className="expense-integrity-note">Les totaux affichés sont calculés à partir des dépenses visibles et du journal append-only des décaissements. Les montants en brouillon sont des engagements non approuvés et ne sont pas inclus dans le reste à décaisser.</p>
    </main>
  </WorkspaceShell>;
}
