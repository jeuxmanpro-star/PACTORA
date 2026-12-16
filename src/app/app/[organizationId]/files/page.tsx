import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadDocumentForm } from "./upload-form";
import { DocumentLibrary } from "./document-library";

export default async function PrivateFilesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: documents, error }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("documents").select("id, title, document_type, status, updated_at, created_by, archived_at, folder_name, reference_code, tags").eq("organization_id", organizationId).order("updated_at", { ascending: false }),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  const activeMember = membership?.status === "active";
  const canViewAudit = activeMember && ["owner", "admin"].includes(membership.role);
  const canManageFinance = activeMember && ["owner", "admin", "manager"].includes(membership.role);
  const canEditFiles = activeMember && membership.role !== "viewer";
  if (!organization) redirect("/app");

  const libraryDocuments = (documents ?? []).map((document) => ({
    ...document,
    tags: document.tags ?? [],
    canChange: canManageFinance || document.created_by === auth.user.id,
  }));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageFinance}><main className="workspace-content">
    <section className="workspace-intro"><p className="eyebrow">{organization.name} / COFFRE PRIVÉ</p><h1>Centre documentaire.</h1><p>Un espace de classement et de recherche pour les fichiers de votre organisation. Les versions restent immuables ; les métadonnées de classement sont modifiables par les personnes autorisées.</p></section>
    {canEditFiles ? <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER UN FICHIER</p><h2>Importer un document</h2></div><Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l&apos;espace</Link></div><div className="workspace-create"><UploadDocumentForm organizationId={organizationId} /></div></section> : <section className="workspace-section"><p className="team-governance-note">Votre rôle permet de consulter le coffre privé, mais pas d’y ajouter de fichiers.</p></section>}
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">BIBLIOTHÈQUE PRIVÉE</p><h2>Rechercher et classer</h2></div><span>{libraryDocuments.length} document(s)</span></div>
      {error ? <p className="auth-error">Impossible de charger le coffre. Vérifiez les migrations et les politiques Storage.</p> : <DocumentLibrary organizationId={organizationId} documents={libraryDocuments} />}
    </section>
  </main></WorkspaceShell>;
}
