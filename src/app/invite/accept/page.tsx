import Link from "next/link";
import { AuthFrame } from "@/app/auth/auth-frame";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AcceptInvitationForm } from "../accept-invitation-form";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Accepter une invitation | PACTORA",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  let signedIn = false;
  let currentEmail: string | null = null;
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    signedIn = Boolean(data.user);
    currentEmail = data.user?.email ?? null;
  } catch {
    signedIn = false;
  }

  return (
    <AuthFrame eyebrow="COLLABORATION" title="Rejoindre un espace." description="Vous avez été invité à collaborer dans une organisation PACTORA.">
        {!validToken ? (
          <p className="auth-v2-error" role="alert">Ce lien d’invitation est incomplet ou invalide.</p>
        ) : signedIn ? (
          <>
            <p className="invite-current-email">Connecté avec <strong>{currentEmail}</strong></p>
            <AcceptInvitationForm token={token} />
          </>
        ) : (
          <div className="invite-signin-note">
            <p>Connectez-vous ou créez un compte avec l’adresse e-mail qui a reçu l’invitation. Revenez ensuite sur ce même lien pour finaliser votre accès.</p>
            <Link className="invite-auth-link" href="/auth/sign-in">Se connecter</Link>
            <Link className="invite-auth-secondary" href="/auth/sign-up">Créer un compte</Link>
          </div>
        )}
    </AuthFrame>
  );
}
