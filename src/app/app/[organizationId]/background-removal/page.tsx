import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BackgroundRemovalStudio } from "./background-removal-studio";

export const dynamic = "force-dynamic";

export default async function BackgroundRemovalPage({ params }: { params: Promise<{ organizationId: string }> }) {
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
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="backgroundRemoval">
    <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA · DÉTOURAGE LOCAL</p><h1>Suppression d’arrière-plan</h1><p>Rendez transparents les fonds unis et exportez vos images en PNG.</p></section><BackgroundRemovalStudio /></main>
  </WorkspaceShell>;
}
