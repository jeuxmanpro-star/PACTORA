import Link from "next/link";
import type { Metadata } from "next";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PublicSignatureForm } from "./signature-form";

export const metadata: Metadata = {
  title: "Invitation de signature | Pactora",
  referrer: "no-referrer",
  robots: { index: false, follow: false, noarchive: true },
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

type InvitationContext = {
  result?: string;
  signer_status?: string;
  request_status?: string;
  document_sha256?: string;
  document_id?: string;
  document_version_id?: string;
  signer_name?: string;
  signing_order?: number;
  can_sign_now?: boolean;
};

export default async function PublicSignaturePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) return <UnavailableInvitation />;

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return <UnavailableInvitation />; }
  const { data, error } = await supabase.rpc("respond_to_signature_invitation", {
    raw_invitation_token: token,
    signer_action: "view",
    typed_name: null,
    consent_accepted: false,
  });
  if (error || !data) return <UnavailableInvitation />;

  const invitation = data as InvitationContext;
  if (!invitation.document_id || !invitation.document_version_id || !invitation.document_sha256 || !invitation.signer_name) {
    return <UnavailableInvitation />;
  }

  let documentTitle = "Document à signer";
  let fileUrl: string | null = null;
  let mimeType = "";
  try {
    const admin = createSupabaseAdminClient();
    const [{ data: document }, { data: version }] = await Promise.all([
      admin.from("documents").select("title").eq("id", invitation.document_id).maybeSingle(),
      admin.from("document_versions").select("storage_path,original_filename,mime_type,checksum_sha256").eq("id", invitation.document_version_id).eq("document_id", invitation.document_id).maybeSingle(),
    ]);
    if (!version || version.checksum_sha256 !== invitation.document_sha256) return <UnavailableInvitation />;
    documentTitle = document?.title ?? version.original_filename;
    mimeType = version.mime_type;
    const { data: signedFile } = await admin.storage.from("pactora-private-documents")
      .createSignedUrl(version.storage_path, 300, { download: false });
    fileUrl = signedFile?.signedUrl ?? null;
  } catch {
    return <UnavailableInvitation />;
  }

  const isPdf = mimeType === "application/pdf";
  const isImage = mimeType.startsWith("image/");
  return <main className="public-sign-shell">
    <header className="public-sign-header"><Link className="auth-brand" href="/"><span className="wordmark-mark">P</span> PACTORA</Link><span className="public-sign-secure">INVITATION SÉCURISÉE</span></header>
    <section className="public-sign-intro">
      <p className="eyebrow">PACTORA SIGN · ÉTAPE {invitation.signing_order ?? 1}</p>
      <h1>Examen et signature</h1>
      <p>Bonjour {invitation.signer_name}. Vérifiez attentivement le document ci-dessous avant de prendre votre décision.</p>
    </section>
    <section className="public-sign-document">
      <div className="public-sign-document-heading"><div><span className="eyebrow">DOCUMENT IMMUTABLE</span><h2>{documentTitle}</h2></div><span className="document-version-chip">Version vérifiée</span></div>
      {fileUrl && isPdf ? <iframe className="public-sign-pdf" src={fileUrl} title={documentTitle} /> : fileUrl && isImage ? <img className="public-sign-image" src={fileUrl} alt={documentTitle} /> : fileUrl ? <a className="sales-submit public-sign-download" href={fileUrl} target="_blank" rel="noreferrer">Ouvrir le document dans un nouvel onglet ↗</a> : <p className="auth-error">L&apos;aperçu du document est momentanément indisponible. La signature est suspendue.</p>}
      <p className="public-sign-integrity">Empreinte SHA-256 : <code>{invitation.document_sha256}</code></p>
    </section>
    <section className="public-sign-decision">
      <p className="eyebrow">VOTRE DÉCISION</p>
      <h2>Confirmer votre identité déclarée</h2>
      <p className="auth-copy">Saisissez exactement le nom indiqué dans l&apos;invitation. Pour signer, vous devrez également accepter le consentement électronique. Cette méthode est une signature électronique par nom saisi ; elle n&apos;est pas présentée comme une signature qualifiée.</p>
      {invitation.can_sign_now === false ? <div className="workspace-empty"><h3>Votre tour n’est pas encore arrivé</h3><p>Les signataires précédents doivent terminer leur étape avant que vous puissiez signer. Revenez sur ce lien après leur confirmation.</p></div> : fileUrl ? <PublicSignatureForm token={token} signerName={invitation.signer_name} /> : null}
    </section>
    <footer className="public-sign-footer">Cette page est personnelle. Ne transférez pas votre lien d&apos;invitation à une autre personne.</footer>
  </main>;
}

function UnavailableInvitation() {
  return <main className="public-sign-shell"><header className="public-sign-header"><Link className="auth-brand" href="/"><span className="wordmark-mark">P</span> PACTORA</Link></header><section className="workspace-empty public-sign-unavailable"><h1>Invitation indisponible</h1><p>Ce lien est invalide, expiré ou a déjà été utilisé. Contactez l&apos;organisation qui vous a envoyé la demande.</p></section></main>;
}
