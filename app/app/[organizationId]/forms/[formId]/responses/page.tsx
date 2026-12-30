import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { FormResponses } from "./form-responses";

export const dynamic = "force-dynamic";

export default async function FormResponsesPage({ params }: { params: Promise<{ organizationId: string; formId: string }> }) {
  const { organizationId, formId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: form }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_forms").select("id,title").eq("organization_id", organizationId).eq("id", formId).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active" || !form) notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="forms" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content"><section className="workspace-intro"><p className="eyebrow">PACTORA · RÉPONSES</p><h1>Résultats du formulaire</h1><p>{form.title}</p><Link className="quiet-button inline-flex mt-3" href={`/app/${organizationId}/forms/${formId}`}>← Retour au constructeur</Link></section><FormResponses organizationId={organizationId} formId={formId} /></main>
  </WorkspaceShell>;
}
