import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell"
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentLibrary } from "./document-library";

export default async function PrivateFilesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: documents, error }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("documents").select("id, title, document_type, status, updated_at").eq("organization_id", organizationId).is("archived_at", null).order("updated_at", { ascending: false }),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  const canViewAudit = membership?.status === "active" && ["owner", "admin"].includes(membership.role);
  const canManageFinance = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const canEditFiles = membership?.status === "active" && membership.role !== "viewer";
  if (!organization) redirect("/app");

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageFinance}><main className="workspace-content">
    {error ? <section className="workspace-section"><p className="auth-error" role="alert">Impossible de charger le coffre. Vérifiez les migrations et les politiques Storage.</p></section> : <DocumentLibrary organizationId={organizationId} documents={documents ?? []} canEditFiles={canEditFiles} />}
    {!canEditFiles && <p className="team-governance-note">Votre rôle permet de consulter le coffre privé, mais pas d’y ajouter ou modifier des fichiers.</p>}
    <div className="vault-back-link"><Link href={`/app/${organizationId}`}>← Retour à l’espace de travail</Link></div>
  </main></WorkspaceShell>;
}
