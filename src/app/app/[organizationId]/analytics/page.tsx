import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { getLastTwelveAnalyticsMonths } from "@/lib/analytics-periods";
import { AnalyticsStudio } from "./analytics-studio";
import "./analytics.css";

export const dynamic = "force-dynamic";

const ANALYTICS_PAGE_SIZE = 1000;
const ANALYTICS_MAX_PAGES = 50;

async function fetchAnalyticsRows<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let page = 0; page < ANALYTICS_MAX_PAGES; page++) {
    const { data, error } = await fetchPage(page * ANALYTICS_PAGE_SIZE, (page + 1) * ANALYTICS_PAGE_SIZE - 1);
    if (error) return { data: null, error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < ANALYTICS_PAGE_SIZE) return { data: rows, error: null };
  }
  return { data: null, error: new Error("Le volume analytique dépasse la limite de sécurité de pagination.") };
}

export default async function AnalyticsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();
  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,currency_code,locale,timezone").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const reportingMonths = getLastTwelveAnalyticsMonths(
    new Date(),
    organization.locale || "fr-FR",
    organization.timezone || "UTC",
  );
  const [firstYear, firstMonth] = reportingMonths[0].key.split("-").map(Number);
  const [lastYear, lastMonth] = reportingMonths[reportingMonths.length - 1].key.split("-").map(Number);
  const rangeStart = `${firstYear}-${String(firstMonth).padStart(2, "0")}-01`;
  const rangeEnd = new Date(Date.UTC(lastYear, lastMonth, 1)).toISOString().slice(0, 10);

  // Read only the twelve displayed calendar months and paginate deterministically.
  // This avoids the previous silent 5,000-row truncation on growing workspaces.
  const [documentsResult, expensesResult] = await Promise.all([
    fetchAnalyticsRows((from, to) => supabase.from("sales_documents")
      .select("id,document_number,document_type,status,issue_date,total_minor,currency,created_at")
      .eq("organization_id", organizationId).gte("issue_date", rangeStart).lt("issue_date", rangeEnd)
      .order("issue_date", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    fetchAnalyticsRows((from, to) => supabase.from("expenses")
      .select("id,expense_number,category,description,status,issue_date,currency,total_minor")
      .eq("organization_id", organizationId).is("archived_at", null).gte("issue_date", rangeStart).lt("issue_date", rangeEnd)
      .order("issue_date", { ascending: true }).order("id", { ascending: true }).range(from, to)),
  ]);
  const documents = documentsResult.data;
  const expenses = expensesResult.data;
  const dataError = documentsResult.error || expensesResult.error;
  const safeDocuments = dataError ? [] : (documents ?? []);
  const safeExpenses = dataError ? [] : (expenses ?? []);
  const currency = organization.currency_code;
  const validDocuments = safeDocuments.filter(d => !["draft", "void"].includes(d.status) && d.currency === currency);
  const validExpenses = safeExpenses.filter(e => !["draft", "void"].includes(e.status) && e.currency === currency);
  const revenue = validDocuments.reduce((sum, d) => sum + BigInt(String(d.total_minor)), 0n);
  const costs = validExpenses.reduce((sum, e) => sum + BigInt(String(e.total_minor)), 0n);
  const monthBuckets = reportingMonths.map(month => ({
    ...month,
    revenue: 0n,
    expenses: 0n,
    documents: 0,
    expenseCount: 0,
  }));
  const bucketMap = new Map(monthBuckets.map(month => [month.key, month]));
  for (const document of validDocuments) {
    const bucket = bucketMap.get(String(document.issue_date).slice(0, 7));
    if (bucket) {
      bucket.revenue += BigInt(String(document.total_minor));
      bucket.documents++;
    }
  }
  for (const expense of validExpenses) {
    const bucket = bucketMap.get(String(expense.issue_date).slice(0, 7));
    if (bucket) {
      bucket.expenses += BigInt(String(expense.total_minor));
      bucket.expenseCount++;
    }
  }

  // Serialize exact minor-unit amounts as strings across the Server/Client boundary.
  const chartMonths = monthBuckets.map(month => ({
    ...month,
    revenue: month.revenue.toString(),
    expenses: month.expenses.toString(),
  }));
  const recentDocs = [...validDocuments].reverse().slice(0, 6).map(document => ({
    number: document.document_number,
    type: document.document_type,
    date: document.issue_date,
    amount: String(document.total_minor),
    status: document.status,
  }));
  const recentExpenses = [...validExpenses].reverse().slice(0, 6).map(expense => ({
    number: expense.expense_number,
    description: expense.description,
    date: expense.issue_date,
    amount: String(expense.total_minor),
    status: expense.status,
  }));
  const expenseRate = revenue > 0n ? Number(costs * 1000n / revenue) / 10 : null;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="analytics"
    canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)}
    canManageFinance={["owner", "admin", "manager"].includes(membership.role)}>
    <main className="workspace-content analytics-page">
      <section className="workspace-intro analytics-intro">
        <p className="eyebrow">PILOTAGE / INTELLIGENCE D’ACTIVITÉ</p>
        <h1>Studio analytique.</h1>
        <p>Une lecture claire de vos ventes et de vos charges enregistrées. Les montants sont séparés par devise et ne sont pas assimilés à des encaissements réels.</p>
      </section>
      {dataError ? <section className="workspace-section"><p className="auth-error">Les données analytiques ne sont pas disponibles. Aucune synthèse partielle n’est affichée.</p></section> : <>
        <section className="analytics-kpis" aria-label="Indicateurs clés">
          <article className="analytics-kpi"><span>VENTES DOCUMENTÉES · 12 MOIS</span><strong>{formatMinorAmount(revenue, currency)}</strong><small>{validDocuments.length} document(s) sur 12 mois, hors brouillons et annulations</small></article>
          <article className="analytics-kpi"><span>CHARGES ENREGISTRÉES · 12 MOIS</span><strong>{formatMinorAmount(costs, currency)}</strong><small>{validExpenses.length} dépense(s) hors brouillons et annulations</small></article>
          <article className="analytics-kpi"><span>ÉCART DOCUMENTAIRE</span><strong>{formatMinorAmount(revenue - costs, currency)}</strong><small>Ventes documentées moins charges enregistrées — pas un solde de caisse</small></article>
          <article className="analytics-kpi"><span>TAUX DE CHARGES</span><strong>{expenseRate !== null ? expenseRate.toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + "%" : "—"}</strong><small>{revenue > 0n ? "Charges / ventes documentées" : "Disponible dès les premières ventes"}</small></article>
        </section>
        <AnalyticsStudio months={chartMonths} currency={currency} documents={recentDocs} expenses={recentExpenses} />
      </>}
    </main>
  </WorkspaceShell>;
}
