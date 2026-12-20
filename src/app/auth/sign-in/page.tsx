import { AuthFrame } from "../auth-frame";
import { SignInForm } from "../auth-forms";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const notice = error === "confirmation" ? "Ce lien de confirmation est invalide ou a expiré. Vérifiez le lien reçu ou reconnectez-vous." : error === "configuration" ? "Le service d’authentification n’est pas encore configuré." : undefined;
  return <AuthFrame eyebrow="VOTRE ESPACE DE TRAVAIL" title="Bon retour." description="Connectez-vous pour retrouver vos opérations et vos documents."><SignInForm notice={notice}/></AuthFrame>;
}
