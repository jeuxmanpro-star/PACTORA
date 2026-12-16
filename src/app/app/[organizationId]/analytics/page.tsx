import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AnalyticsStudio } from "./analytics-studio";
import { visualizationConfigSchema } from "@/lib/visualization";

export const dynamic = "force-dynamic";

type Snapshot = {
  currency: string;
  monthly_documents: Array<{ period: string; documents: number; invoices: number; invoice_total_minor: number | string; quotes: number }>;
  monthly_payments: Array<{ period: string; amount_minor: number | string; payments: number }>;
  documents_by_type: Array<{ type: string; count: number }>;
  documents_by_status: Array<{ status: string; count: number }>;
};

export default async function AnalyticsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name,currency_code,timezone").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
  const start = new Date(`${today}T00:00:00.000Z`);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 23);
  const fromDate = start.toISOString().slice(0, 10);

  const [{ data: snapshotData, error: snapshotError }, { data: viewRows, error: viewsError }] = await Promise.all([
    supabase.rpc("get_organization_visualization_snapshot", {
      target_organization_id: organizationId, from_date: fromDate, to_date: today,
    }),
    supabase.from("organization_visualization_views")
      .select("id,name,data_source,config,revision")
      .eq("organization_id", organizationId).is("archived_at", null)
      .order("updated_at", { ascending: false }).limit(100),
  ]);
  const snapshot = snapshotData as Snapshot | null;
  const views = (viewRows ?? []).flatMap((row) => {
    const config = visualizationConfigSchema.safeParse(row.config);
    return config.success ? [{ ...row, config: config.data, data_source: row.data_source as "documents_monthly" | "invoice_amounts_monthly" | "payments_monthly" | "documents_by_type" | "documents_by_status" }] : [];
  });
  const loadError = snapshotError ?? viewsError;
  const canManage = ["owner", "admin", "manager"].includes(membership.role);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="analytics" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">PILOTAGE / VISUALISATION DES DONNÉES</p>
        <h1>Vos données prennent forme.</h1>
        <p>Changez de mesure, de période, de type de graphique et de style. Les montants sont séparés par devise et les séries proviennent des données réelles de l’organisation.</p>
      </section>
      {loadError || !snapshot ? <section className="workspace-section"><p className="auth-error">Le moteur de visualisation n’a pas pu charger les données. Vérifiez que la migration du studio visuel est appliquée.</p></section> : <AnalyticsStudio organizationId={organizationId} snapshot={snapshot} savedViews={views} canManage={canManage}/>}
    </main>
  </WorkspaceShell>;
}
