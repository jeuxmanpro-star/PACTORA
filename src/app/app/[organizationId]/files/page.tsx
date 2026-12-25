import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell"
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadDocumentForm } from "./upload-form";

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
      <WorkspaceModuleRail organizationId={organizationId} active="documents" showOperations={canViewAudit} />
    <section className="workspace-intro"><p className="eyebrow">{organization.name} / COFFRE PRIVÉ</p><h1>Vos documents.</h1><p>Stockage privé, accès contrôlé par organisation et versions immuables.</p></section>
    {canEditFiles ? <section id="document-upload" className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER UN FICHIER</p><h2>Importer un document</h2></div><div className="workspace-actions"><Link className="quiet-button" href={`/app/${organizationId}/documents/pact/import`}>Importer un fichier .pact</Link><Link className="quiet-button" href={`/app/${organizationId}/word-studio`}>Studio Word</Link><Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l&apos;espace</Link></div></div><div className="workspace-create"><UploadDocumentForm organizationId={organizationId} /></div></section> : <section className="workspace-section"><p className="team-governance-note">Votre rôle permet de consulter le coffre privé, mais pas d’y ajouter de fichiers.</p></section>}
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ARCHIVE DOCUMENTAIRE</p><h2>Documents enregistrés</h2></div><span>{documents?.length ?? 0} document(s)</span></div>
      {error ? <p className="auth-error">Impossible de charger le coffre. Vérifiez les migrations et les politiques Storage.</p> : documents && documents.length ? <div className="file-list">{documents.map((document) => <Link className="file-card" href={`/app/${organizationId}/files/${document.id}`} key={document.id}><span className="file-icon">DOC</span><div><h3>{document.title}</h3><p>{document.document_type.replaceAll("_", " ")} · {new Date(document.updated_at).toLocaleDateString("fr-FR")}</p></div><span className="file-open">Ouvrir ↗</span></Link>)}</div> : <div className="workspace-empty"><h3>Le coffre est vide.</h3><p>Ajoutez votre premier fichier pour commencer à constituer votre archive privée.</p></div>}
    </section>
  </main></WorkspaceShell>;
}
