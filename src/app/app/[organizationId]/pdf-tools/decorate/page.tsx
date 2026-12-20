import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PdfDecorationTool } from "./pdf-decoration-tool";

export const dynamic = "force-dynamic";

export default async function PdfDecorationPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="documents" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">OUTILS DOCUMENTAIRES</p><div className="workspace-section-heading"><div><h1>Atelier PDF</h1><p>Ajoutez un filigrane ou une numérotation à vos documents.</p></div><Link className="quiet-button" href={`/app/${organizationId}/documents`}>← Documents</Link></div></section>
      {membership.role === "viewer" ? <p className="team-governance-note">Votre rôle autorise la consultation, mais pas la modification de fichiers.</p> : <PdfDecorationTool organizationId={organizationId} />}
    </main>
  </WorkspaceShell>;
}
