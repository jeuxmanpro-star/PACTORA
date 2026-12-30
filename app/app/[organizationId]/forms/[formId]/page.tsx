import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FormBuilder } from "./form-builder";

export const dynamic = "force-dynamic";

export default async function FormEditorPage({ params }: { params: Promise<{ organizationId: string; formId: string }> }) {
  const { organizationId, formId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="forms" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA · CONSTRUCTEUR DE FORMULAIRES</p><h1>Éditeur de formulaire</h1><p>Composez vos questions, ajustez leur ordre et publiez votre formulaire.</p></section><FormBuilder organizationId={organizationId} formId={formId} /></main>
  </WorkspaceShell>;
}
