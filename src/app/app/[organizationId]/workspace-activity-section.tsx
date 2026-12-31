import { ActivitySignatureChart } from "./activity-signature-chart";
import { getOrganizationContext } from "@/lib/supabase/organization-context";

type SupabaseServerClient = Awaited<ReturnType<typeof getOrganizationContext>>["supabase"];

type WorkspaceActivitySectionProps = {
  supabase: SupabaseServerClient;
  organizationId: string;
  locale: string;
};

/**
 * The monthly activity RPC is independent from the dashboard's first paint.
 * Keep it behind its own Suspense boundary so a slow aggregate cannot delay
 * contacts, document creation or the rest of the workspace.
 */
export async function WorkspaceActivitySection({
  supabase,
  organizationId,
  locale,
}: WorkspaceActivitySectionProps) {
  const activityStart = new Date();
  activityStart.setMonth(activityStart.getMonth() - 5, 1);
  activityStart.setHours(0, 0, 0, 0);

  const { data: monthlyActivityRows, error } = await supabase.rpc("get_organization_monthly_document_activity", {
    p_organization_id: organizationId,
    p_from: new Date(Date.UTC(activityStart.getFullYear(), activityStart.getMonth(), 1)).toISOString().slice(0, 10),
    p_to: new Date(Date.UTC(activityStart.getFullYear(), activityStart.getMonth() + 6, 1)).toISOString().slice(0, 10),
  });

  type MonthlyActivityRow = { month_start: string; document_count: number | string };
  const monthlyActivity = ((monthlyActivityRows ?? []) as MonthlyActivityRow[]).map((month) => {
    const monthDate = new Date(month.month_start + "T00:00:00.000Z");
    return {
      key: month.month_start,
      label: monthDate.toLocaleDateString(locale, { month: "short", timeZone: "UTC" }).replace(".", ""),
      count: Number(month.document_count) || 0,
    };
  });
  const activityTotal = monthlyActivity.reduce((sum, month) => sum + month.count, 0);

  return (
    <section className="workspace-section pactora-pulse-section" aria-labelledby="pactora-pulse-title">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">SIGNATURE D’ACTIVITÉ · 06 MOIS</p><h2 id="pactora-pulse-title">Le rythme de votre activité</h2></div>
        <div className="pulse-total"><strong>{error ? "—" : activityTotal}</strong><span>{error ? "Données indisponibles" : "documents sur 6 mois"}</span></div>
      </div>
      {error ? <p className="auth-error" role="status">Les données d’activité ne sont pas disponibles.</p> : (
        <ActivitySignatureChart months={monthlyActivity} total={activityTotal} />
      )}
    </section>
  );
}
