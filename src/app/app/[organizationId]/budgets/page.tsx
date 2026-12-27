import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { BudgetForm } from "../budget-form";

export const dynamic = "force-dynamic";

type BudgetPerformance = {
  budget_id: string;
  budget_name: string;
  period_start: string;
  period_end: string;
  currency: string;
  budget_status: "draft" | "active";
  category: string;
  budgeted_minor: number | string;
  committed_minor: number | string;
  paid_cash_minor: number | string;
  remaining_minor: number | string;
  credited_minor: number | string;
  purchase_order_committed_minor: number | string;
  expense_committed_minor: number | string;
};
type BudgetPurchaseOrder = { purchase_order_id:string; order_number:string; description:string; status:string; currency:string; issue_date:string; expected_date:string|null; category:string; line_description:string; line_total_minor:number|string; invoiced_minor:number|string; };

const categoryLabels: Record<string, string> = {
  rent: "Loyer", utilities: "Eau et électricité", payroll: "Personnel",
  transport: "Transport", supplies: "Fournitures", equipment: "Équipements",
  marketing: "Marketing", telecom: "Télécommunications", taxes: "Impôts et taxes",
  insurance: "Assurances", maintenance: "Maintenance",
  professional_services: "Services professionnels", other: "Autres",
};

export default async function BudgetsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();
  const canManage = ["owner", "admin", "manager"].includes(membership.role);

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,currency_code,timezone").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const { data: performance, error: performanceError } = await supabase
    .from("expense_budget_performance")
    .select("budget_id,budget_name,period_start,period_end,currency,budget_status,category,budgeted_minor,committed_minor,paid_cash_minor,remaining_minor,purchase_order_committed_minor,expense_committed_minor,credited_minor")
    .eq("organization_id", organizationId)
    .order("period_start", { ascending: false }) as { data: BudgetPerformance[] | null; error: { message: string } | null };

  const { data: purchaseOrderRows } = await supabase.from("expense_budget_purchase_order_detail")
    .select("purchase_order_id,order_number,description,status,currency,issue_date,expected_date,category,line_description,line_total_minor,invoiced_minor")
    .eq("organization_id", organizationId)
    .gte("issue_date", performance?.reduce((min, row) => row.period_start < min ? row.period_start : min, "9999-12-31") ?? "9999-12-31")
    .lte("issue_date", performance?.reduce((max, row) => row.period_end > max ? row.period_end : max, "0000-01-01") ?? "0000-01-01") as { data: BudgetPurchaseOrder[] | null };
  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === "year")?.value}-${todayParts.find((part) => part.type === "month")?.value}-${todayParts.find((part) => part.type === "day")?.value}`;
  const budgets = new Map<string, BudgetPerformance[]>();
  for (const row of performance ?? []) budgets.set(row.budget_id, [...(budgets.get(row.budget_id) ?? []), row]);

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="budgets" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={canManage}>
      <main className="workspace-content budget-page">
        <section className="workspace-intro">
          <p className="eyebrow">PILOTAGE FINANCIER / BUDGETS</p>
          <h1>Maîtrisez vos dépenses.</h1>
          <p>Comparez les enveloppes prévues, les engagements approuvés et les paiements réellement effectués.</p>
        </section>
        {canManage && <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">PLANIFICATION</p><h2>Créer un budget</h2></div><span>Devise de référence : {organization.currency_code}</span></div>
          <div className="workspace-create"><BudgetForm organizationId={organizationId} currency={organization.currency_code} today={today} /></div>
        </section>}
        <section className="workspace-section">
          <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI DES ENVELOPPES</p><h2>Performance budgétaire</h2></div><span>{budgets.size} budget(s)</span></div>
          {performanceError ? <p className="auth-error">Les données budgétaires ne sont pas disponibles. Vérifiez que la migration des budgets est appliquée.</p> : budgets.size ? (
            <div className="budget-list">
              {[...budgets.entries()].map(([id, rows]) => {
                const first = rows[0];
                const budgetOrders = (purchaseOrderRows ?? []).filter((order) =>
                  order.currency === first.currency && order.issue_date >= first.period_start && order.issue_date <= first.period_end
                  && rows.some((row) => row.category === order.category)
                );
                return <article className="budget-card" key={id}>
                  <div className="budget-card-heading"><div><small>{first.period_start} — {first.period_end}</small><h3>{first.budget_name}</h3></div><span className={first.budget_status === "active" ? "budget-state is-active" : "budget-state"}>{first.budget_status === "active" ? "Actif" : "Brouillon"}</span></div>
                  <div className="budget-table-wrap"><table className="budget-table"><thead><tr><th>Catégorie</th><th>Budget</th><th>Engagé brut</th><th>Dont commandes</th><th>Avoirs</th><th>Engagé net</th><th>Payé cash</th><th>Disponible net</th></tr></thead><tbody>
                    {rows.map((row) => <tr key={row.category}><th scope="row">{categoryLabels[row.category] ?? row.category}</th><td>{formatMinorAmount(row.budgeted_minor, row.currency)}</td><td>{formatMinorAmount(row.committed_minor, row.currency)}</td><td>{formatMinorAmount(row.purchase_order_committed_minor, row.currency)}</td><td>{formatMinorAmount(row.credited_minor, row.currency)}</td><td>{formatMinorAmount(BigInt(String(row.committed_minor))-BigInt(String(row.credited_minor)), row.currency)}</td><td>{formatMinorAmount(row.paid_cash_minor, row.currency)}</td><td className={BigInt(row.remaining_minor) < 0n ? "budget-negative" : ""}>{formatMinorAmount(row.remaining_minor, row.currency)}</td></tr>)}
                  </tbody></table></div>
                  {budgetOrders.length > 0 && <details className="budget-order-details">
                    <summary>{budgetOrders.length} ligne(s) de commande fournisseur dans cette période</summary>
                    <div className="budget-order-list">{budgetOrders.map((order, index) => {
                      const outstanding = BigInt(String(order.line_total_minor)) - BigInt(String(order.invoiced_minor));
                      return <div key={order.purchase_order_id + "-" + index}>
                        <span><strong>{order.order_number}</strong> · {order.line_description} <small>({categoryLabels[order.category] ?? order.category})</small></span>
                        <span>{formatMinorAmount(order.line_total_minor, order.currency)} · Facturé {formatMinorAmount(order.invoiced_minor, order.currency)} · Reste {formatMinorAmount(outstanding > 0n ? outstanding : 0n, order.currency)}</span>
                      </div>;
                    })}</div>
                  </details>}
                </article>;
              })}
            </div>
          ) : <div className="workspace-empty"><h3>Aucun budget enregistré.</h3><p>Créez une enveloppe par période et catégorie pour commencer à suivre les engagements et les sorties de trésorerie.</p></div>}
        </section>
        <p className="budget-definition-note"><strong>Règle de calcul :</strong> « Engagé brut » additionne les dépenses approuvées et le reliquat des bons non encore facturés. « Dont commandes » isole ce reliquat. « Avoirs » représente les crédits fournisseurs imputés, sans mouvement de trésorerie. « Engagé net » est l’engagement brut diminué des avoirs. « Payé cash » reste distinct des crédits ; le disponible tient compte de l’engagement net.</p>
      </main>
    </WorkspaceShell>
  );
}
