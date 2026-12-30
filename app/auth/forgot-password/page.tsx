import type { Metadata } from "next";
import { AuthFrame } from "../auth-frame";
import { ForgotPasswordForm } from "../recovery-forms";

export const metadata: Metadata = { title: "Mot de passe oublié" };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const notice = error === "link" ? "Ce lien de réinitialisation est invalide ou a expiré. Demandez un nouveau lien ci-dessous." : undefined;
  return <AuthFrame eyebrow="RÉCUPÉRATION DU COMPTE" title="Mot de passe oublié ?" description="Indiquez votre adresse e-mail pour recevoir un lien de réinitialisation."><ForgotPasswordForm notice={notice}/></AuthFrame>;
}
