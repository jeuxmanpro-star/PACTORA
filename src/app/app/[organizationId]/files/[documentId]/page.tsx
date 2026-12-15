import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSignatureRequestForm } from "../signature-request-form";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export default async function PrivateDocumentPage({ params }: { params: Promise<{ organizationId: string; documentId: string }> }) {
  const { organizationId, documentId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: document, error }, { data: versions }, { data: organization }, { data: membership }] = await Promise.all([
    supabase.from("documents").select("id, title, document_type, description, created_at").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions").select("id, version_number, original_filename, mime_type, byte_size, created_at").eq("document_id", documentId).eq("organization_id", organizationId).order("version_number", { ascending: false }),
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (error || !document) notFound();
  const canManageSignatures = membership?.status === "active" && ["owner", "admin", "manager"].includes(membership.role);
  type SigningMember = { userId: string; name: string; email: string };
  let signingMembers: SigningMember[] = [];
  if (canManageSignatures) {
    const { data: activeMemberships } = await supabase.from("organization_memberships")
      .select("user_id")
      .eq("organization_id", organizationId)
      .eq("status", "active");
    const memberIds = (activeMemberships ?? []).map((item) => item.user_id);
    if (memberIds.length > 0) {
      const admin = createSupabaseAdminClient();
      const members = await Promise.all(memberIds.map(async (userId) => {
        const [{ data: profile }, userResult] = await Promise.all([
          admin.from("profiles").select("display_name").eq("user_id", userId).maybeSingle(),
          admin.auth.admin.getUserById(userId),
        ]);
        const user = userResult.data.user;
        if (userResult.error || !user?.email) return null;
        const metadataName = user.user_metadata?.full_name;
        return {
          userId,
          name: profile?.display_name?.trim() || (typeof metadataName === "string" ? metadataName : "") || user.email,
          email: user.email,
        };
      }));
      signingMembers = members.filter((member): member is SigningMember => member !== null);
    }
  }
  type SignatureRequestRow = { id: string; title: string; status: string; created_at: string; expires_at: string; completed_at: string | null };
  type SignatureSignerRow = { id: string; request_id: string; signer_order: number; signer_kind: string; signer_name: string; signer_email: string; status: string };
  let signatureRequests: SignatureRequestRow[] = [];
  let signatureSigners: SignatureSignerRow[] = [];
  if (canManageSignatures) {
    const { data: requests } = await supabase.from("signature_requests")
      .select("id,title,status,created_at,expires_at,completed_at")
      .eq("organization_id", organizationId)
      .eq("document_id", documentId)
      .order("created_at", { ascending: false });
    signatureRequests = (requests ?? []) as SignatureRequestRow[];
    if (signatureRequests.length > 0) {
      const { data: signers } = await supabase.from("signature_signers")
        .select("id,request_id,signer_order,signer_kind,signer_name,signer_email,status")
        .in("request_id", signatureRequests.map((request) => request.id))
        .order("signer_order", { ascending: true });
      signatureSigners = (signers ?? []) as SignatureSignerRow[];
    }
  }

  return <main className="workspace-shell">
    <header className="workspace-topbar"><Link className="auth-brand" href={`/app/${organizationId}/files`}><span className="wordmark-mark">P</span> PACTORA</Link><form action={signOutAction}><button className="quiet-button" type="submit">Se déconnecter</button></form></header>
    <section className="workspace-intro"><p className="eyebrow">{organization?.name ?? "ORGANISATION"} / COFFRE PRIVÉ</p><h1>{document.title}</h1><p>{document.document_type.replaceAll("_", " ")} · {versions?.length ?? 0} version(s)</p></section>
    <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">VERSIONS IMMUTABLES</p><h2>Historique du fichier</h2></div><Link className="quiet-button" href={`/app/${organizationId}/files`}>Tous les documents</Link></div>
      {versions && versions.length ? <div className="file-list">{versions.map((version) => <div className="file-card" key={version.id}><span className="file-icon">V{version.version_number}</span><div><h3>{version.original_filename}</h3><p>{version.mime_type} · {(version.byte_size / 1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleString("fr-FR")}</p></div><Link className="file-open" href={`/app/${organizationId}/files/${documentId}/versions/${version.id}`}>Télécharger ↗</Link></div>)}</div> : <div className="workspace-empty"><p>Aucune version enregistrée.</p></div>}
    </section>

    {canManageSignatures && signatureRequests.length > 0 && <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">SUIVI ET PREUVES</p><h2>Demandes de signature</h2></div><span>{signatureRequests.length} demande(s)</span></div>
      <div className="file-list">{signatureRequests.map((request) => {
        const requestSigners = signatureSigners.filter((signer) => signer.request_id === request.id);
        const signedCount = requestSigners.filter((signer) => signer.status === "signed").length;
        const statusLabel = request.status === "completed" ? "Terminée" : request.status === "open" ? "En attente" : request.status === "expired" ? "Expirée" : "Annulée";
        return <div className="file-card" key={request.id}>
          <span className="file-icon">{signedCount}/{requestSigners.length}</span>
          <div><h3>{request.title}</h3><p>{statusLabel} · {new Date(request.created_at).toLocaleDateString("fr-FR")} · {requestSigners.map((signer) => signer.signer_name + " : " + (signer.status === "signed" ? "signé" : "en attente")).join(" · ")}</p></div>
          <div className="file-actions">{requestSigners.some((signer) => signer.signer_kind === "internal" && signer.status !== "signed") && <Link className="file-open" href={"/app/" + organizationId + "/signatures/" + request.id + "/sign"}>Accès interne ↗</Link>}<Link className="file-open" href={"/app/" + organizationId + "/files/" + documentId + "/signatures/" + request.id + "/proof"}>{request.status === "completed" ? "Dossier de preuve ↗" : "Suivre ↗"}</Link></div>
        </div>;
      })}</div>
    </section>}
    {canManageSignatures && versions && versions.length > 0 && <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">SIGNATURE ÉLECTRONIQUE</p><h2>Faire signer ce document</h2></div></div>
      <p className="team-governance-note">La demande sera liée à une version précise du fichier. Le signataire recevra un accès adapté à son type de compte.</p>
      <div className="workspace-create">
        <CreateSignatureRequestForm
          organizationId={organizationId}
          documentId={documentId}
          documentTitle={document.title}
          versions={versions.map((version) => ({ id: version.id, version_number: version.version_number, original_filename: version.original_filename }))}
          members={signingMembers}
        />
      </div>
    </section>}
  </main>;
}
