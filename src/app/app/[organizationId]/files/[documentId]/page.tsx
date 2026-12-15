import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: signatureRequests }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("signature_requests").select("id,status,created_at,completed_at").eq("document_id", documentId).eq("organization_id", organizationId).order("created_at", { ascending: false }),
  ]);
  if (error || !document) notFound();

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p></div><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link></div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">PACTORA SIGN</p><h2>Demandes de signature</h2></div>
      </div>
      {signatureRequests && signatureRequests.length ? <div className="file-list">{signatureRequests.map((request) => <div className="file-card" key={request.id}><span className="file-icon">S</span><div><h3>Demande {request.id.slice(0, 8)}</h3><p>{request.status.replaceAll("_", " ")} · {new Date(request.created_at).toLocaleString("fr-FR")}</p></div><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/signatures/${request.id}`}>Ouvrir le dossier ↗</Link></div>)}</div> : <div className="workspace-empty"><p>Aucune demande de signature enregistrée pour ce document.</p></div>}
    </section>
  </main>;
}
