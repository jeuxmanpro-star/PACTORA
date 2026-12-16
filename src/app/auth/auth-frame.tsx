import Link from "next/link";
import type { ReactNode } from "react";
import { PactoraMark } from "../pactora-mark";
import { ThemeSwitch } from "../app/theme-switch";

type AuthFrameProps = { children: ReactNode; title: string; description: string; eyebrow: string };

/**
 * Shared PACTORA authentication experience.
 * Keep authentication actions and server behaviour in auth-forms/actions;
 * this component owns presentation only.
 */
export function AuthFrame({ children, title, description, eyebrow }: AuthFrameProps) {
  return (
    <main className="auth-v2 auth-liquid">
      <header className="auth-v2-header auth-liquid-header">
        <Link href="/" className="auth-v2-brand auth-liquid-brand">
          <PactoraMark size={42} />
          <span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span>
        </Link>
        <div className="auth-liquid-header-right">
          <span className="auth-liquid-secure"><i aria-hidden="true" /> ENVIRONNEMENT SÉCURISÉ</span>
          <ThemeSwitch />
        </div>
      </header>

      <div className="auth-v2-body auth-liquid-body">
        <aside className="auth-v2-aside auth-liquid-aside" aria-label="À propos de PACTORA">
          <div className="auth-liquid-atmosphere" aria-hidden="true">
            <span className="auth-liquid-halo auth-liquid-halo-one" />
            <span className="auth-liquid-halo auth-liquid-halo-two" />
            <span className="auth-liquid-orbit auth-liquid-orbit-one" />
            <span className="auth-liquid-orbit auth-liquid-orbit-two" />
            <svg className="auth-liquid-object" viewBox="0 0 460 560" fill="none">
              <defs>
                <linearGradient id="auth-glass-main" x1="86" y1="55" x2="380" y2="480" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FFFFFF" stopOpacity=".94" />
                  <stop offset=".22" stopColor="#B9A8FF" stopOpacity=".68" />
                  <stop offset=".48" stopColor="#6B73FF" stopOpacity=".18" />
                  <stop offset=".72" stopColor="#FFFFFF" stopOpacity=".76" />
                  <stop offset="1" stopColor="#7B65D8" stopOpacity=".42" />
                </linearGradient>
                <linearGradient id="auth-glass-edge" x1="105" y1="75" x2="362" y2="482" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FFFFFF" />
                  <stop offset=".38" stopColor="#A9A0FF" />
                  <stop offset=".7" stopColor="#FFFFFF" />
                  <stop offset="1" stopColor="#8A7AE7" />
                </linearGradient>
                <filter id="auth-liquid-displace" x="-25%" y="-25%" width="150%" height="150%">
                  <feTurbulence type="fractalNoise" baseFrequency=".012 .018" numOctaves="2" seed="8">
                    <animate attributeName="baseFrequency" values=".012 .018;.016 .011;.012 .018" dur="12s" repeatCount="indefinite" />
                  </feTurbulence>
                  <feDisplacementMap in="SourceGraphic" scale="10" />
                </filter>
                <filter id="auth-liquid-shadow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="18" />
                </filter>
              </defs>
              <ellipse cx="238" cy="474" rx="124" ry="22" fill="#6D61D8" opacity=".22" filter="url(#auth-liquid-shadow)" />
              <g filter="url(#auth-liquid-displace)">
                <path d="M112 105C112 78 134 57 161 57H300C326 57 346 78 346 104V137C346 163 326 183 300 183H215V248H286C314 248 334 269 334 296V326C334 353 313 374 286 374H215V429C215 454 195 474 170 474H158C133 474 112 454 112 429V105Z" fill="url(#auth-glass-main)" fillOpacity=".46" stroke="url(#auth-glass-edge)" strokeWidth="3" />
                <path d="M145 107C145 96 154 87 165 87H296C306 87 314 95 314 106V133C314 144 305 153 294 153H185V278H284C295 278 303 287 303 298V324C303 335 294 344 283 344H185V427" stroke="white" strokeOpacity=".82" strokeWidth="8" strokeLinecap="round" />
                <path d="M126 110C126 91 141 76 160 76H294" stroke="white" strokeOpacity=".7" strokeWidth="2" strokeLinecap="round" />
                <path d="M224 182H301" stroke="#FFFFFF" strokeOpacity=".38" strokeWidth="2" />
                <path d="M126 390C147 406 167 409 185 399" stroke="#FFFFFF" strokeOpacity=".5" strokeWidth="3" strokeLinecap="round" />
              </g>
              <circle cx="355" cy="115" r="4" fill="#FFFFFF" />
              <circle cx="91" cy="333" r="3" fill="#B8A9FF" />
              <circle cx="333" cy="420" r="5" fill="#FFFFFF" fillOpacity=".7" />
            </svg>
            <span className="auth-liquid-light auth-liquid-light-one" />
            <span className="auth-liquid-light auth-liquid-light-two" />
          </div>

          <div className="auth-liquid-aside-content">
            <p className="auth-v2-kicker"><span /> VOTRE ESPACE DE CONFIANCE</p>
            <h2>Le travail avance.<br /><em>Tout est à sa place.</em></h2>
            <p className="auth-liquid-lead">Documents, facturation, relations et signatures : retrouvez vos opérations dans un seul espace, pensé pour la clarté.</p>
            <div className="auth-liquid-points">
              <span><i aria-hidden="true">✓</i> Vos activités réunies</span>
              <span><i aria-hidden="true">✓</i> Vos accès protégés</span>
              <span><i aria-hidden="true">✓</i> Votre organisation, en mouvement</span>
            </div>
          </div>

          <div className="auth-v2-glass auth-liquid-glass-note">
            <span className="auth-v2-glass-mark"><PactoraMark size={34} /></span>
            <span><strong>La confiance, au quotidien.</strong><small>Une plateforme. Toutes vos opérations.</small></span>
            <span className="auth-liquid-note-spark" aria-hidden="true">✦</span>
          </div>
          <p className="auth-v2-aside-foot">PACTORA <span>·</span> INNOVER. SIMPLIFIER. AVANCER.</p>
        </aside>

        <section className="auth-v2-panel auth-liquid-panel" aria-labelledby="auth-title">
          <div className="auth-liquid-panel-top">
            <span className="auth-liquid-panel-mark"><PactoraMark size={25} /></span>
            <span>ESPACE PERSONNEL</span>
          </div>
          <div className="auth-v2-panel-inner auth-liquid-panel-inner">
            <p className="auth-v2-kicker"><span /> {eyebrow}</p>
            <h1 id="auth-title">{title}</h1>
            <p className="auth-v2-description">{description}</p>
            {children}
            <div className="auth-liquid-privacy"><span aria-hidden="true">◈</span> Vos informations restent privées et protégées.</div>
            <Link className="auth-v2-back" href="/">← Retour à l’accueil</Link>
          </div>
          <div className="auth-liquid-panel-foot"><span>PACTORA</span><span>ONE PLATFORM. EVERY OPERATION.</span></div>
        </section>
      </div>

      <footer className="auth-v2-footer auth-liquid-footer">
        <span>© {new Date().getFullYear()} PACTORA</span>
        <span>CONFIDENTIALITÉ <i /> SÉCURITÉ <i /> CONFIANCE</span>
      </footer>
    </main>
  );
}
