import Link from "next/link";
import type { ReactNode } from "react";
import { PactoraMark } from "../pactora-mark";
import { ThemeSwitch } from "../app/theme-switch";

type AuthFrameProps = { children: ReactNode; title: string; description: string; eyebrow: string };

/**
 * PACTORA's immersive authentication canvas.
 * Presentation only: authentication actions remain in auth-forms/actions.
 */
export function AuthFrame({ children, title, description, eyebrow }: AuthFrameProps) {
  return (
    <main className="auth-v2 auth-liquid-v2">
      <div className="auth-liquid-v2-scene" aria-hidden="true">
        <span className="auth-liquid-v2-aurora auth-liquid-v2-aurora-a" />
        <span className="auth-liquid-v2-aurora auth-liquid-v2-aurora-b" />
        <span className="auth-liquid-v2-wave auth-liquid-v2-wave-a" />
        <span className="auth-liquid-v2-wave auth-liquid-v2-wave-b" />
        <span className="auth-liquid-v2-orb auth-liquid-v2-orb-a" />
        <span className="auth-liquid-v2-orb auth-liquid-v2-orb-b" />
        <span className="auth-liquid-v2-grid" />
      </div>

      <header className="auth-liquid-v2-header">
        <Link href="/" className="auth-liquid-v2-brand" aria-label="PACTORA, accueil">
          <span className="auth-liquid-v2-brand-mark"><PactoraMark size={42} /></span>
          <span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span>
        </Link>
        <div className="auth-liquid-v2-header-actions">
          <span className="auth-liquid-v2-secure"><i aria-hidden="true" /> CONNEXION SÉCURISÉE</span>
          <ThemeSwitch />
        </div>
      </header>

      <section className="auth-liquid-v2-stage" aria-labelledby="auth-title">
        <div className="auth-liquid-v2-copy">
          <p className="auth-liquid-v2-kicker"><span /> UN ESPACE. TOUTES VOS OPÉRATIONS.</p>
          <h2>Votre activité,<br /><em>en parfaite harmonie.</em></h2>
          <p>Documents, facturation, trésorerie et signatures réunis dans un espace de travail clair, fluide et maîtrisé.</p>
          <div className="auth-liquid-v2-proof">
            <span><i>✓</i> Une vision centralisée</span>
            <span><i>✓</i> Des échanges maîtrisés</span>
            <span><i>✓</i> Un espace conçu pour avancer</span>
          </div>
          <div className="auth-liquid-v2-emblem" aria-hidden="true">
            <div className="auth-liquid-v2-emblem-glow" />
            <div className="auth-liquid-v2-emblem-disc"><PactoraMark size={190} /></div>
            <span className="auth-liquid-v2-emblem-orbit auth-liquid-v2-emblem-orbit-a" />
            <span className="auth-liquid-v2-emblem-orbit auth-liquid-v2-emblem-orbit-b" />
          </div>
        </div>

        <section className="auth-liquid-v2-card" aria-labelledby="auth-title">
          <div className="auth-liquid-v2-card-top">
            <span className="auth-liquid-v2-card-mark"><PactoraMark size={30} /></span>
            <span>VOTRE ESPACE PERSONNEL</span>
            <span className="auth-liquid-v2-card-status"><i /> PRIVÉ</span>
          </div>
          <div className="auth-liquid-v2-card-content">
            <p className="auth-v2-kicker"><span /> {eyebrow}</p>
            <h1 id="auth-title">{title}</h1>
            <p className="auth-v2-description">{description}</p>
            {children}
            <div className="auth-liquid-v2-privacy"><span aria-hidden="true">◇</span> Vos informations restent privées et protégées.</div>
            <Link className="auth-v2-back" href="/">← Retour à l’accueil</Link>
          </div>
          <div className="auth-liquid-v2-card-bottom"><span>PACTORA</span><span>INNOVER · SIMPLIFIER · AVANCER</span></div>
        </section>
      </section>

      <footer className="auth-liquid-v2-footer">
        <span>© {new Date().getFullYear()} PACTORA</span>
        <span>CONFIANCE <i /> CLARTÉ <i /> MAÎTRISE</span>
      </footer>
    </main>
  );
}
