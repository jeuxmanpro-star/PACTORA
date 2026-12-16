import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadDocumentForm } from "./upload-form";
import { DocumentLifecycleActions } from "./document-lifecycle-actions";

export default async function PrivateFilesPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: documents, error }, { data: archivedDocuments, error: archiveError }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("documents").select("id, title, document_type, status, updated_at, created_by").eq("organization_id", organizationId).eq("status", "active").is("archived_at", null).order("updated_at", { ascending: false }),
    supabase.from("documents").select("id, title, document_type, status, updated_at, created_by, archived_at").eq("organization_id", organizationId).eq("status", "archived").not("archived_at", "is", null).order("archived_at", { ascending: false }),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  const activeMember = membership?.status === "active";
  const canViewAudit = activeMember && ["owner", "admin"].includes(membership.role);
  const canManageFinance = activeMember && ["owner", "admin", "manager"].includes(membership.role);
  const canEditFiles = activeMember && membership.role !== "viewer";
  if (!organization) redirect("/app");

  const canChange = (createdBy: string) => canManageFinance || createdBy === auth.user.id;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageFinance}><main className="workspace-content">
    <section className="workspace-intro"><p className="eyebrow">{organization.name} / COFFRE PRIVÉ</p><h1>Vos documents.</h1><p>Stockage privé, accès contrôlé par organisation et versions immuables. L’archivage conserve les versions sans les rendre téléchargeables.</p></section>
    {canEditFiles ? <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER UN FICHIER</p><h2>Importer un document</h2></div><Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l&apos;espace</Link></div><div className="workspace-create"><UploadDocumentForm organizationId={organizationId} /></div></section> : <section className="workspace-section"><p className="team-governance-note">Votre rôle permet de consulter le coffre privé, mais pas d’y ajouter de fichiers.</p></section>}
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ARCHIVE DOCUMENTAIRE</p><h2>Documents actifs</h2></div><span>{documents?.length ?? 0} document(s)</span></div>
      {error ? <p className="auth-error">Impossible de charger le coffre. Vérifiez les migrations et les politiques Storage.</p> : documents && documents.length ? <div className="file-list">{documents.map((document) => <article className="file-card" key={document.id}><span className="file-icon">DOC</span><div><h3>{document.title}</h3><p>{document.document_type.replaceAll("_", " ")} · {new Date(document.updated_at).toLocaleDateString("fr-FR")}</p></div><Link className="file-open" href={`/app/${organizationId}/files/${document.id}`}>Ouvrir ↗</Link>{canChange(document.created_by) && <DocumentLifecycleActions organizationId={organizationId} documentId={document.id} archived={false} />}</article>)}</div> : <div className="workspace-empty"><h3>Le coffre est vide.</h3><p>Ajoutez votre premier fichier pour commencer à constituer votre archive privée.</p></div>}
    </section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ÉLÉMENTS CONSERVÉS</p><h2>Documents archivés</h2></div><span>{archivedDocuments?.length ?? 0} document(s)</span></div>
      {archiveError ? <p className="auth-error">Impossible de charger les documents archivés.</p> : archivedDocuments && archivedDocuments.length ? <div className="file-list">{archivedDocuments.map((document) => <article className="file-card" key={document.id}><span className="file-icon">ARC</span><div><h3>{document.title}</h3><p>{document.document_type.replaceAll("_", " ")} · Archivé le {document.archived_at ? new Date(document.archived_at).toLocaleDateString("fr-FR") : "—"}</p><p>Les versions sont conservées, mais les téléchargements sont désactivés.</p></div>{canChange(document.created_by) && <DocumentLifecycleActions organizationId={organizationId} documentId={document.id} archived={true} />}</article>)}</div> : <div className="workspace-empty"><p>Aucun document archivé.</p></div>}
    </section>
  </main></WorkspaceShell>;
}
