"use client";

import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";
import { useActionState } from "react";
import { signInAction, type AuthActionState } from "../actions";

const initialState: AuthActionState = {};

export default function SignInPage() {
  const [state, action, pending] = useActionState(signInAction, initialState);
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link href="/" className="auth-brand"><PactoraMark size={34} /> PACTORA</Link>
        <p className="eyebrow">VOTRE ESPACE DE TRAVAIL</p>
        <h1>Bon retour.</h1>
        <p className="auth-copy">Connectez-vous pour retrouver vos opérations et documents.</p>
        <form action={action} className="auth-form">
          <label htmlFor="email">Adresse e-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
          <label htmlFor="password">Mot de passe</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required minLength={8} maxLength={128} />
          {state.error && <p className="auth-error" role="alert">{state.error}</p>}
          <button type="submit" disabled={pending}>{pending ? "Connexion…" : "Se connecter"}</button>
        </form>
        <Link className="auth-demo-link" href="/demo">Découvrir Pactora sans connexion ↗</Link>
        <p className="auth-switch">Pas encore de compte ? <Link href="/auth/sign-up">Créer un compte</Link></p>
        <Link className="auth-back" href="/">← Retour à l&apos;accueil</Link>
      </section>
    </main>
  );
}
