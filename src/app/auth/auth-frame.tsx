import Link from "next/link";
import type { ReactNode } from "react";
import { PactoraMark } from "../pactora-mark";
import { ThemeSwitch } from "../app/theme-switch";

type AuthFrameProps = { children: ReactNode; title: string; description: string; eyebrow: string };

/** One continuous PACTORA liquid-glass canvas; auth behavior stays in auth-forms/actions. */
export function AuthFrame({ children, title, description, eyebrow }: AuthFrameProps) {
  return (
    <main className="auth-v2 auth-liquid-v2">
      <svg className="auth-liquid-v2-filter-defs" aria-hidden="true" focusable="false">
        <defs>
          <filter id="pactora-liquid-lens" x="-12%" y="-12%" width="124%" height="124%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.018" numOctaves="1" seed="7" result="lens-map" />
            <feDisplacementMap in="SourceGraphic" in2="lens-map" scale="12" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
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

      <section className="auth-liquid-v2-stage auth-liquid-v2-stage-centered" aria-labelledby="auth-title">
        <div className="auth-liquid-v2-backdrop-mark" aria-hidden="true">
          <span className="auth-liquid-v2-backdrop-glow" />
          <PactoraMark size={360} />
        </div>
        <div className="auth-liquid-v2-intro">
          <p className="auth-liquid-v2-kicker"><span /> UN ESPACE. TOUTES VOS OPÉRATIONS.</p>
          <p>Documents, facturation, relations et signatures, réunis dans un seul espace.</p>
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
