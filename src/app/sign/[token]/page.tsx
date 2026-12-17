import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PublicSignatureForm } from "./public-signature-form";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Signature électronique | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicSignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  let request: {
    envelope_id: string; title: string; message: string | null; document_title: string;
    signer_name: string; signer_email: string; status: string; expires_at: string; can_sign: boolean;
  } | null = null;
  if (validToken) {
    try {
      const supabase = await createSupabaseServerClient();
      const { data } = await supabase.rpc("get_public_signature_request", { provided_token: token });
      const row: unknown = Array.isArray(data) ? data[0] : null;
      if (row && typeof row === "object") request = row as NonNullable<typeof request>;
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
            <PublicSignatureForm token={token} signerName={request.signer_name} canSign={request.can_sign} />
          </>
        )}
        <p className="auth-back">Signature électronique simple · nom déclaré et consentement explicite.</p>
      </section>
    </main>
  );
}
