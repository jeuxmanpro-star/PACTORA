import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PdfMergeTool } from "./pdf-merge-tool";

export const dynamic = "force-dynamic";

export default async function PdfMergePage({ params }: { params: Promise<{ organizationId: string }> }) {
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
      <section className="workspace-intro"><p className="eyebrow">OUTILS DOCUMENTAIRES</p><div className="workspace-section-heading"><div><h1>Atelier PDF</h1><p>Assemblez plusieurs documents en un seul fichier.</p></div><Link className="quiet-button" href={`/app/${organizationId}/documents`}>← Documents</Link></div></section>
      {membership.role === "viewer" ? <p className="team-governance-note">Votre rôle autorise la consultation, mais pas la création de fichiers.</p> : <PdfMergeTool organizationId={organizationId} />}
    </main>
  </WorkspaceShell>;
}
