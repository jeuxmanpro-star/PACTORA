import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignatureRequestForm } from "../signature-request-form";
import { SignatureRequestControls } from "../signature-request-controls";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, status, created_at").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();
  const canManageSignatures = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  const latestVersion = versions?.[0];
  const { data: signatureRequests } = canManageSignatures
    ? await supabase.from("signature_requests")
        .select("id,status,created_at,expires_at,signature_signers(id,signer_type,display_name,email,status,signing_order,invitation_email_status)")
        .eq("document_id", documentId)
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
    : { data: [] };

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p></div><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link></div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>
    {canManageSignatures && signatureRequests && signatureRequests.length > 0 && <section className="workspace-section signature-history-section"><p className="eyebrow">SUIVI DES SIGNATURES</p><h2 className="detail-section-title">Demandes de signature</h2><div className="sales-document-list">{signatureRequests.map((request) => <article className="sales-document-card signature-request-card" key={request.id}><div><h3>{request.status.replaceAll("_", " ")}</h3><p>Créée le {new Date(request.created_at).toLocaleDateString("fr-FR")} · expiration {new Date(request.expires_at).toLocaleDateString("fr-FR")}</p><ul>{(request.signature_signers ?? []).sort((a,b) => a.signing_order - b.signing_order).map((signer) => <li key={signer.email}>{signer.signing_order}. {signer.display_name} — {signer.status} · e-mail : {signer.invitation_email_status === "sent" ? "transmis au fournisseur" : signer.invitation_email_status === "failed" ? "échec" : "non configuré"}</li>)}</ul><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/signatures/${request.id}/evidence`}>Exporter le dossier de preuve ↗</Link>
        <SignatureRequestControls organizationId={organizationId} documentId={documentId} requestId={request.id} requestStatus={request.status} signers={request.signature_signers ?? []} /></div></article>)}</div></section>}
    {canManageSignatures && document.status === "active" && latestVersion && <section className="workspace-section signature-request-section"><p className="eyebrow">PACTORA SIGN</p><h2 className="detail-section-title">Faire signer cette version</h2><p className="auth-copy">La demande est attachée à la version V{latestVersion.version_number}. Toute modification ultérieure du document nécessitera une nouvelle demande.</p><div className="workspace-create"><SignatureRequestForm organizationId={organizationId} documentId={documentId} documentVersionId={latestVersion.id} /></div></section>}
  </main>;
}
