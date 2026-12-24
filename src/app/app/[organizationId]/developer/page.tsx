import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DeveloperApiKeys } from "./developer-api-keys";
import { DeveloperWebhooks } from "./developer-webhooks";

export const dynamic = "force-dynamic";

export default async function DeveloperPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active" || !["owner","admin"].includes(membership.role)) notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="developer" canViewAudit canManageTeam canManageFinance>
    <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA · PLATEFORME DÉVELOPPEUR</p><h1>API & intégrations</h1><p>Gérez les accès techniques de votre organisation. Les clés sont hachées et limitées par permission.</p></section><DeveloperApiKeys organizationId={organizationId} /><DeveloperWebhooks organizationId={organizationId} /></main>
  </WorkspaceShell>;
}
