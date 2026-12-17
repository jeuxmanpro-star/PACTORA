"use client";

import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";
import { useActionState } from "react";
import { signUpAction, type AuthActionState } from "../actions";

const initialState: AuthActionState = {};

export default function SignUpPage() {
  const [state, action, pending] = useActionState(signUpAction, initialState);
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link href="/" className="auth-brand"><PactoraMark size={34} /> PACTORA</Link>
        <p className="eyebrow">COMMENCER AVEC PACTORA</p>
        <h1>Créez votre compte.</h1>
        <p className="auth-copy">Un compte pour centraliser votre activité dans un espace organisé.</p>
        <form action={action} className="auth-form">
          <label htmlFor="fullName">Nom complet</label>
          <input id="fullName" name="fullName" autoComplete="name" required minLength={2} maxLength={120} />
          <label htmlFor="email">Adresse e-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} />
          <label htmlFor="password">Mot de passe</label>
          <input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} />
          {state.error && <p className="auth-error" role="alert">{state.error}</p>}
          {state.message && <p className="auth-success" role="status">{state.message}</p>}
          <button type="submit" disabled={pending}>{pending ? "Création…" : "Créer mon compte"}</button>
        </form>
        <Link className="auth-demo-link" href="/demo">Explorer Pactora sans créer de compte ↗</Link>
        <p className="auth-switch">Vous avez déjà un compte ? <Link href="/auth/sign-in">Se connecter</Link></p>
        <Link className="auth-back" href="/">← Retour à l&apos;accueil</Link>
      </section>
    </main>
  );
}
