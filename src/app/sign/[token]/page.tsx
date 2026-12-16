import { createClient } from "@supabase/supabase-js";
import { notFound } from "next/navigation";
import { InvitationResponseForm } from "./invitation-response-form";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Invitation de signature | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PublicSignatureInvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) notFound();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return <main className="auth-shell"><section className="auth-card"><h1>Service indisponible</h1><p>La consultation sécurisée des documents n&apos;est pas configurée.</p></section></main>;
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: invitation, error } = await supabase.rpc("open_signature_invitation", {
    raw_invitation_token: token,
  });
  if (error || !invitation) notFound();

  const placementsReady = invitation.placements_ready !== false;
  const canSignNow = invitation.can_sign_now !== false;

  return (
    <main className="auth-shell">
      <section className="auth-card" style={{ width: "min(920px, 100%)" }}>
        <p className="eyebrow">PACTORA SIGN / INVITATION PRIVÉE</p>
        <h1>Document à signer</h1>
        <p>{invitation.document_title}</p>
        <p>Signataire : {invitation.signer_display_name} · Expiration : {new Date(invitation.request_expires_at).toLocaleString("fr-FR")}</p>

        {!placementsReady ? (
          <div className="workspace-empty" role="status">
            <p className="eyebrow">PRÉPARATION DU DOCUMENT</p>
            <h2>Les champs de signature sont en cours de préparation.</h2>
            <p>L’organisateur configure les emplacements de signature et de tampon. Votre lien reste personnel ; vous pourrez consulter et signer le document dès que cette préparation sera terminée.</p>
            <a className="quiet-button" href={`/sign/${token}`}>Actualiser le statut</a>
          </div>
        ) : canSignNow ? (
          <>
            <div style={{ width: "100%", minHeight: 520, border: "1px solid var(--border, #d9dce5)", borderRadius: 12, overflow: "hidden" }}>
              <iframe
                title="Document original à consulter avant signature"
                src={`/api/signature-invitations/${token}/document`}
                style={{ width: "100%", height: 600, border: 0 }}
                referrerPolicy="no-referrer"
              />
            </div>
            <p className="team-governance-note">Empreinte SHA-256 de la version présentée : <code>{invitation.document_sha256}</code></p>
            <InvitationResponseForm token={token} signerName={invitation.signer_display_name} />
          </>
        ) : (
          <div className="workspace-empty">
            <p className="eyebrow">SIGNATURE SÉQUENTIELLE</p>
            <h2>Votre tour n&apos;est pas encore arrivé.</h2>
            <p>{invitation.waiting_for_signers_count} signataire(s) précédent(s) doivent terminer avant que vous puissiez consulter et signer ce document.</p>
            <p>Votre lien reste individuel et sera disponible lorsque les étapes précédentes seront terminées.</p>
            <a className="quiet-button" href={`/sign/${token}`}>Actualiser le statut</a>
          </div>
        )}
      </section>
    </main>
  );
}
