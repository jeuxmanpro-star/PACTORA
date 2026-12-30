import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { WorkflowEditorLoader } from "./workflow-editor-loader";
import { WorkflowRunPanel } from "./workflow-run-panel";
import { WorkflowWebhookManager } from "./workflow-webhook-manager";

export const dynamic = "force-dynamic";

export default async function WorkflowDetailPage({ params }: { params: Promise<{ organizationId: string; workflowId: string }> }) {
  const { organizationId, workflowId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: workflow }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_workflows").select("id,name").eq("organization_id", organizationId).eq("id", workflowId).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active" || !workflow) notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="automations" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content workflow-editor-page">
      <section className="workspace-intro"><p className="eyebrow">AUTOMATISATION / ÉDITEUR VISUEL</p><div className="workspace-section-heading"><div><h1>{workflow.name}</h1><p>Reliez les événements, les conditions et les actions de votre organisation.</p></div><Link className="quiet-button" href={`/app/${organizationId}/automations`}>← Tous les scénarios</Link></div></section>
      <section className="workspace-section workflow-editor-section"><WorkflowEditorLoader organizationId={organizationId} workflowId={workflowId} workflowName={workflow.name} /></section>
      <WorkflowWebhookManager organizationId={organizationId} workflowId={workflowId} canManage={membership.role !== "viewer"} />
      <WorkflowRunPanel organizationId={organizationId} workflowId={workflowId} canRun={membership.role !== "viewer"} />
    </main>
  </WorkspaceShell>;
}
