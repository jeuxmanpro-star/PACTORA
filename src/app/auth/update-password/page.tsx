import type { Metadata } from "next";
import Link from "next/link";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { AuthFrame } from "../auth-frame";
import { UpdatePasswordForm } from "../recovery-forms";

export const metadata: Metadata = { title: "Nouveau mot de passe", robots: { index: false, follow: false } };

/** The form is shown only to a session opened by a recovery link (or an already signed-in user). */
async function hasSession(): Promise<boolean> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    return !error && Boolean(data.user);
  } catch {
    return false;
  }
}

export default async function UpdatePasswordPage() {
  if (!(await hasSession())) {
    return <AuthFrame eyebrow="RÉCUPÉRATION DU COMPTE" title="Lien expiré." description="Pour votre sécurité, un lien de réinitialisation ne peut être utilisé que pendant une durée limitée.">
      <p className="auth-v2-error" role="alert">Ce lien de réinitialisation est invalide ou a expiré.</p>
      <p className="auth-v2-switch"><Link href="/auth/forgot-password">Demander un nouveau lien</Link></p>
    </AuthFrame>;
  }
  return <AuthFrame eyebrow="RÉCUPÉRATION DU COMPTE" title="Nouveau mot de passe." description="Choisissez un mot de passe que vous n’utilisez nulle part ailleurs."><UpdatePasswordForm/></AuthFrame>;
}
