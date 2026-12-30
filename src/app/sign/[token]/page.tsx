import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { PublicSignatureForm } from "./public-signature-form";

export const dynamic = "force-dynamic";
type PublicSignatureRequest = {
  envelope_id: string; title: string; message: string | null; document_title: string;
  signer_name: string; signer_email: string; status: string; expires_at: string; can_sign: boolean;
};

export const metadata = {
  title: "Signature électronique | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicSignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  let previewUrl: string | null = null;
  let previewError: string | null = null;
  let request: PublicSignatureRequest | null = null;
  if (validToken) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.rpc("get_public_signature_request", { provided_token: token });
      const row: unknown = Array.isArray(data) ? data[0] : null;
      if (row && typeof row === "object") request = row as PublicSignatureRequest;
      if (request?.can_sign) {
        const admin = createSupabaseAdminClient();
        const { data: previewData, error: previewLookupError } = await admin.rpc("get_public_signature_preview", { provided_token: token });
        const previewRow = Array.isArray(previewData) ? previewData[0] : previewData;
        if (!previewLookupError && previewRow && previewRow.mime_type === "application/pdf" && previewRow.byte_size <= 52428800) {
          const { data: signedPreview, error: signedPreviewError } = await admin.storage
            .from("pactora-private-documents").createSignedUrl(previewRow.storage_path, 120);
          if (!signedPreviewError) previewUrl = signedPreview.signedUrl;
        }
        if (!previewUrl) previewError = "Le PDF source exact n’est pas disponible pour un aperçu sécurisé. Aucune signature ne peut être recueillie.";
      }
    } catch { request = null; }
  }
  return (
    <main className="auth-shell">
      <section className="auth-card invite-accept-card">
        <Link href="/" className="auth-brand"><PactoraMark size={34} /> PACTORA</Link>
        <p className="eyebrow">PACTORA SIGN</p>
        <h1>Signature électronique</h1>
        {!request ? (
          <p className="auth-error" role="alert">Cette demande de signature est introuvable, expirée ou indisponible.</p>
        ) : (
          <>
            <h2>{request.title}</h2>
            <p className="auth-copy">Document concerné : <strong>{request.document_title}</strong></p>
            {request.message && <p>{request.message}</p>}
            <p className="invite-current-email">Signataire : <strong>{request.signer_name}</strong> · {request.signer_email}</p>
            <p className="auth-copy">Échéance : {new Date(request.expires_at).toLocaleString("fr-FR")}</p>
            {previewUrl ? <section className="workspace-panel" aria-label="Aperçu du document à signer"><h2>Document à examiner</h2><iframe title="Aperçu du document PDF à signer" src={previewUrl} width="100%" height="640" referrerPolicy="no-referrer" style={{ border: "1px solid var(--border, #d7dbe5)", borderRadius: 12, background: "#fff" }} /><p className="auth-copy">Cet aperçu correspond à la version PDF figée dans le circuit. Le lien temporaire expire automatiquement.</p></section> : previewError ? <p className="auth-error" role="alert">{previewError}</p> : null}
            <PublicSignatureForm token={token} signerName={request.signer_name} canSign={request.can_sign && Boolean(previewUrl)} canDelegate={request.can_sign} />
          </>
        )}
        <p className="auth-back">Signature électronique simple · nom déclaré et consentement explicite. LOCUS est facultatif : les coordonnées proviennent du navigateur et ne constituent pas une vérification de présence ou d’identité.</p>
      </section>
    </main>
  );
}
