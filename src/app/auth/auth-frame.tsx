import Link from "next/link";
import type { ReactNode } from "react";
import { PactoraMark } from "../pactora-mark";
import { ThemeSwitch } from "../app/theme-switch";

type AuthFrameProps = { children: ReactNode; title: string; description: string; eyebrow: string };

/** Shared public authentication shell. The form itself stays on an opaque surface. */
export function AuthFrame({ children, title, description, eyebrow }: AuthFrameProps) {
  return (
    <main className="auth-v2">
      <header className="auth-v2-header">
        <Link href="/" className="auth-v2-brand">
          <PactoraMark size={39}/><span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span>
        </Link>
        <ThemeSwitch />
      </header>
      <div className="auth-v2-body">
        <aside className="auth-v2-aside" aria-label="À propos de PACTORA">
          <div className="auth-v2-orbit auth-v2-orbit-one" aria-hidden="true"/><div className="auth-v2-orbit auth-v2-orbit-two" aria-hidden="true"/>
          <div className="auth-v2-aside-copy"><p className="auth-v2-kicker"><span/> PENSÉ POUR AVANCER ENSEMBLE</p><h2>Tout ce qui compte,<br/><em>au même endroit.</em></h2><p>Un espace pour organiser vos documents, vos relations et vos opérations au quotidien.</p></div>
          <div className="auth-v2-glass" aria-hidden="true"><span className="auth-v2-glass-mark"><PactoraMark size={35}/></span><span><strong>Un espace qui vous ressemble.</strong><small>Clarté, organisation, collaboration.</small></span></div>
          <p className="auth-v2-aside-foot">ONE PLATFORM. EVERY OPERATION.</p>
        </aside>
        <section className="auth-v2-panel" aria-labelledby="auth-title">
          <div className="auth-v2-panel-inner"><p className="auth-v2-kicker"><span/> {eyebrow}</p><h1 id="auth-title">{title}</h1><p className="auth-v2-description">{description}</p>{children}<Link className="auth-v2-back" href="/">← Retour à l’accueil</Link></div>
        </section>
      </div>
      <footer className="auth-v2-footer"><span>PACTORA · ONE PLATFORM. EVERY OPERATION.</span><span>Vos opérations, réunies.</span></footer>
    </main>
  );
}
