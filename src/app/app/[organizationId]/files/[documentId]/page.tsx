import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DocumentLifecycleActions } from "../document-lifecycle-actions";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at, created_by, status, archived_at, folder_name, reference_code, tags").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, checksum_sha256, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();

  const canManage = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const canChangeLifecycle = canManage || document.created_by === auth.user.id;
  const archived = document.status === "archived";

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p>\n      <p>{document.folder_name ?? "Sans dossier"}{document.reference_code ? ` · Réf. ${document.reference_code}` : ""}</p>\n      {document.tags?.length > 0 && <p>Étiquettes : {document.tags.join(" · ")}</p>\n      }
      {archived && <p className="team-governance-note">Ce document est archivé depuis le {document.archived_at ? new Date(document.archived_at).toLocaleDateString("fr-FR") : "une date inconnue"}. Les versions sont conservées, mais leurs téléchargements sont suspendus.</p>}
      {!archived && <p>Document actif · versions immuables · empreintes SHA-256 conservées.</p>}
      {canChangeLifecycle && <DocumentLifecycleActions organizationId={organizationId} documentId={documentId} archived={archived} />}
    </section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p>{version.checksum_sha256 && <p className="file-checksum">SHA-256 · <code>{version.checksum_sha256}</code></p>}</div>{archived ? <span className="file-open" aria-label="Téléchargement suspendu">Suspendu</span> : <Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link>}</div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
  </main>;
}
