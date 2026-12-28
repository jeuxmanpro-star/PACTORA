import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { LogoStudioLoader } from "./logo-studio-loader";

export const dynamic = "force-dynamic";

export default async function LogoStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="logoStudio">
    <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA · IDENTITÉ VISUELLE</p><h1>Studio de logos</h1><p>Créez des signatures visuelles originales et exportez-les en SVG ou PNG haute définition.</p></section><LogoStudioLoader initialName={organization.name} organizationId={organizationId} /></main>
  </WorkspaceShell>;
}
