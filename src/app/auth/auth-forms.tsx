"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { signInAction, signUpAction, type AuthActionState } from "./actions";

const initialState: AuthActionState = {};

function PasswordField({ newPassword, invalid }: { newPassword?: boolean; invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <div className="auth-v2-field">
    <label htmlFor="password">Mot de passe</label>
    <div className="auth-v2-password"><input id="password" name="password" type={visible ? "text" : "password"} autoComplete={newPassword ? "new-password" : "current-password"} required minLength={8} maxLength={128} aria-invalid={invalid || undefined} aria-describedby={newPassword ? "password-hint" : undefined}/><button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={visible}>{visible ? "Masquer" : "Afficher"}</button></div>
    {newPassword && <small id="password-hint">8 caractères minimum.</small>}
  </div>;
}

export function SignInForm({ notice }: { notice?: string }) {
  const [state, action, pending] = useActionState(signInAction, initialState);
  return <>
    {notice && !state.error && <p className="auth-v2-notice" role="status">{notice}</p>}
    <form action={action} className="auth-v2-form" aria-busy={pending} aria-describedby={state.error ? "sign-in-error" : undefined}>
      <div className="auth-v2-field"><label htmlFor="email">Adresse e-mail</label><input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} placeholder="vous@exemple.com" aria-invalid={state.error ? true : undefined}/></div>
      <PasswordField invalid={Boolean(state.error)} />
      {state.error && <p id="sign-in-error" className="auth-v2-error" role="alert">{state.error}</p>}
      <button className="auth-v2-submit" type="submit" disabled={pending}>{pending ? "Connexion en cours…" : "Se connecter"}<span aria-hidden="true">↗</span></button>
    </form>
    <p className="auth-v2-switch">Pas encore de compte ? <Link href="/auth/sign-up">Créer un compte</Link></p>
  </>;
}

export function SignUpForm() {
  const [state, action, pending] = useActionState(signUpAction, initialState);
  return <>
    {state.message ? <div className="auth-v2-success" role="status"><strong>Vérifiez votre boîte e-mail</strong><p>{state.message}</p><Link href="/auth/sign-in">Aller à la connexion →</Link></div> : <form action={action} className="auth-v2-form" aria-busy={pending} aria-describedby={state.error ? "sign-up-error" : undefined}>
      <div className="auth-v2-field"><label htmlFor="fullName">Nom complet</label><input id="fullName" name="fullName" autoComplete="name" required minLength={2} maxLength={120} placeholder="Votre nom" aria-invalid={state.error ? true : undefined}/></div>
      <div className="auth-v2-field"><label htmlFor="email">Adresse e-mail</label><input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} placeholder="vous@exemple.com" aria-invalid={state.error ? true : undefined}/></div>
      <PasswordField newPassword invalid={Boolean(state.error)} />
      {state.error && <p id="sign-up-error" className="auth-v2-error" role="alert">{state.error}</p>}
      <button className="auth-v2-submit" type="submit" disabled={pending}>{pending ? "Création en cours…" : "Créer mon compte"}<span aria-hidden="true">↗</span></button>
    </form>}
    <p className="auth-v2-switch">Vous avez déjà un compte ? <Link href="/auth/sign-in">Se connecter</Link></p>
  </>;
}
