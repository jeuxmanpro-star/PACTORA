"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { AuthActionState } from "./actions";
import { requestPasswordResetAction, updatePasswordAction } from "./recovery-actions";

const initialState: AuthActionState = {};

export function ForgotPasswordForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState(requestPasswordResetAction, initialState);
  return <>
    {notice && !state.error && !state.message && <p className="auth-v2-notice" role="status">{notice}</p>}
    {state.message ? <div className="auth-v2-success" role="status"><strong>Vérifiez votre boîte e-mail</strong><p>{state.message}</p><Link href="/auth/sign-in">Retour à la connexion →</Link></div> : <form action={action} className="auth-v2-form">
      <div className="auth-v2-field"><label htmlFor="email">Adresse e-mail</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="vous@exemple.com" aria-describedby="email-hint"/><small id="email-hint">L’adresse utilisée pour créer votre compte.</small></div>
      {state.error && <p className="auth-v2-error" role="alert">{state.error}</p>}
      <button className="auth-v2-submit" type="submit" disabled={pending}>{pending ? "Envoi en cours…" : "Recevoir le lien"}<span aria-hidden="true">↗</span></button>
    </form>}
    <p className="auth-v2-switch">Vous vous souvenez de votre mot de passe ? <Link href="/auth/sign-in">Se connecter</Link></p>
  </>;
}

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePasswordAction, initialState);
  const [visible, setVisible] = useState(false);
  const type = visible ? "text" : "password";
  return <form action={action} className="auth-v2-form">
    <div className="auth-v2-field">
      <label htmlFor="password">Nouveau mot de passe</label>
      <div className="auth-v2-password"><input id="password" name="password" type={type} autoComplete="new-password" required minLength={8} maxLength={128} aria-describedby="password-hint"/><button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "Masquer les mots de passe" : "Afficher les mots de passe"} aria-pressed={visible}>{visible ? "Masquer" : "Afficher"}</button></div>
      <small id="password-hint">8 caractères minimum.</small>
    </div>
    <div className="auth-v2-field"><label htmlFor="passwordConfirmation">Confirmez le mot de passe</label><input id="passwordConfirmation" name="passwordConfirmation" type={type} autoComplete="new-password" required minLength={8} maxLength={128}/></div>
    {state.error && <p className="auth-v2-error" role="alert">{state.error}</p>}
    <button className="auth-v2-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le mot de passe"}<span aria-hidden="true">↗</span></button>
  </form>;
}
