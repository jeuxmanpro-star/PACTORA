import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { EditDocumentForm } from "./edit-form";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions, error: versionsError }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at, created_by").eq("id", documentId).eq("organization_id", organizationId).eq("status", "active").is("archived_at", null).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, checksum_sha256, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();

  if (!organization) notFound();
  const active = membership?.status === "active";
  const canManage = active && ["owner", "admin", "manager"].includes(membership.role);
  const canEdit = active && (canManage || (membership.role === "member" && document.created_by === auth.user.id));
  const canViewAudit = active && ["owner", "admin"].includes(membership.role);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManage}><main className="workspace-content document-detail">
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versionsError ? "Versions indisponibles" : `${versions?.length ?? 0} version(s)`}</p></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">FICHE DOCUMENTAIRE</p><h2>Informations</h2></div></div>
      {canEdit ? <EditDocumentForm organizationId={organizationId} document={document} /> : <div className="document-readonly"><p>{document.description || "Aucune description."}</p><p>Votre rôle permet la consultation de cette fiche.</p></div>}
    </section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versionsError ? <div className="workspace-empty" role="alert"><p>Impossible de charger les versions. Réessayez plus tard.</p></div> : versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p>{version.checksum_sha256 && <p className="file-checksum">SHA-256 · <code>{version.checksum_sha256}</code></p>}</div><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link></div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
  </main></WorkspaceShell>;
}
