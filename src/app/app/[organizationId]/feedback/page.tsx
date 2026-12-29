import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { FeedbackForm } from "./feedback-form";
import "./feedback.css";
export const dynamic = "force-dynamic";
export default async function OrganizationFeedbackPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));
  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();
  if (context.organizationError || !context.organization) notFound();
  const { data: recentFeedback } = await context.supabase
    .from("organization_feedback")
    .select("id, category, rating, message, status, created_at, page_path")
    .eq("organization_id", organizationId)
    .eq("user_id", context.user.id)
    .order("created_at", { ascending: false })
    .limit(10);
  return <WorkspaceShell organizationId={organizationId} organizationName={context.organization.name} active="feedback"
    canViewAudit={["owner","admin"].includes(context.membership.role)}
    canManageTeam={["owner","admin"].includes(context.membership.role)}
    canManageFinance={["owner","admin","manager"].includes(context.membership.role)}>
    <main className="workspace-content feedback-page">
      <section className="workspace-intro"><p className="eyebrow">PACTORA / AMÉLIORATION CONTINUE</p><h1>Votre avis compte.</h1>
        <p>Signalez un problème, proposez une idée ou dites-nous ce qui rend votre travail plus simple.</p></section>
      <FeedbackForm organizationId={organizationId} initialFeedback={recentFeedback ?? []} />
    </main>
  </WorkspaceShell>;
}
