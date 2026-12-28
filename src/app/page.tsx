import Link from "next/link";
import { PactoraMark } from "./pactora-mark";
import { ThemeSwitch } from "./app/theme-switch";
import { getPublicOrigin } from "@/lib/site-url";

const modules = [
  { number: "01", title: "Documents & coffre", description: "Centralisez les fichiers de votre organisation, leurs versions et les éléments de preuve dans un espace privé.", detail: "COFFRE · VERSIONS · PREUVES", icon: "document" },
  { number: "02", title: "Ventes & facturation", description: "Suivez le cycle commercial, du devis à la facture, jusqu’aux paiements, reçus et relances.", detail: "DEVIS · FACTURES · PAIEMENTS", icon: "invoice" },
  { number: "03", title: "Comptabilité & trésorerie", description: "Pilotez les dépenses, budgets, comptes, rapprochements et opérations comptables de votre organisation.", detail: "COMPTABILITÉ · BUDGETS · TRÉSORERIE", icon: "invoice" },
  { number: "04", title: "Achats & fournisseurs", description: "Structurez vos demandes, consultations, commandes, réceptions et relations fournisseurs.", detail: "FOURNISSEURS · COMMANDES · RÉCEPTIONS", icon: "people" },
  { number: "05", title: "Contrats & signatures", description: "Préparez les circuits de signature, suivez les participants et conservez les documents et preuves associés.", detail: "CONTRATS · CIRCUITS · CERTIFICATS", icon: "contract" },
  { number: "06", title: "Pilotage & outils", description: "Retrouvez vos analyses, automatisations, tâches et ateliers de création dans un environnement commun.", detail: "ANALYSES · WORKFLOWS · STUDIOS", icon: "spark" },
] as const;

function ModuleIcon({ name }: { name: typeof modules[number]["icon"] }) {
  const paths = {
    document: <><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 15.5h6"/></>,
    invoice: <><path d="M5 3.5h14v17l-3-1.5-4 1.5-4-1.5-3 1.5z"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/></>,
    people: <><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.4-3.2 2.3-5 5.5-5s5.1 1.8 5.5 5M16 5.5a3 3 0 0 1 0 5.8M16.5 14c2.3.5 3.6 2.2 4 5"/></>,
    contract: <><path d="M5 3.5h14v17H5zM8 8h8M8 11.5h8M8 15h4"/><path d="m14 17 1.5 1.5L19 15"/></>,
    sign: <><path d="M4 19.5h16M6 15l1.5-4 7.8-7.8 2.8 2.8-7.8 7.8zM13.8 4.7l2.8 2.8"/></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

const showcaseNavigation = [
  { label: "Vue d’ensemble", icon: "overview" },
  { label: "Documents", icon: "documents" },
  { label: "Facturation", icon: "invoice" },
  { label: "Contacts", icon: "contacts" },
  { label: "Contrats", icon: "contracts" },
] as const;

function ShowcaseNavIcon({ name }: { name: typeof showcaseNavigation[number]["icon"] }) {
  const icons = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
    documents: <><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 15.5h6"/></>,
    invoice: <><path d="M5 3.5h14v17l-3-1.5-4 1.5-4-1.5-3 1.5z"/><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4"/></>,
    contacts: <><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.4-3.2 2.3-5 5.5-5s5.1 1.8 5.5 5M16 5.5a3 3 0 0 1 0 5.8M16.5 14c2.3.5 3.6 2.2 4 5"/></>,
    contracts: <><path d="M5 3.5h14v17H5zM8 8h8M8 11.5h8M8 15h4"/><path d="m14 17 1.5 1.5L19 15"/></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

function DashboardPreview() {
  return (
    <figure className="showcase" aria-label="Illustration de l’interface PACTORA avec des données fictives">
      <div className="showcase-orbit showcase-orbit-one" aria-hidden="true" />
      <div className="showcase-orbit showcase-orbit-two" aria-hidden="true" />
      <div className="showcase-window" aria-hidden="true">
        <div className="showcase-top"><div className="showcase-dots"><i/><i/><i/></div><span>VOTRE ESPACE DE TRAVAIL</span><span>•••</span></div>
        <div className="showcase-layout">
          <div className="showcase-sidebar"><div className="showcase-logo"><PactoraMark size={28}/><strong>PACTORA</strong></div><small>ESPACE DE TRAVAIL</small>{showcaseNavigation.map((item, index) => <div key={item.label} className={index === 0 ? "showcase-nav selected" : "showcase-nav"}><ShowcaseNavIcon name={item.icon}/>{item.label}</div>)}<div className="showcase-profile"><span>O</span><div><b>Organisation</b><small>Espace professionnel</small></div></div></div>
          <div className="showcase-content"><div className="showcase-bar"><span>Mon espace <b> / </b> Vue d’ensemble</span><span>◌ &nbsp; ☼</span></div><div className="showcase-inner"><div className="showcase-welcome"><div><small>VOTRE ACTIVITÉ</small><h3>Tout avance, ensemble.</h3><p>Une vue claire sur vos opérations.</p></div><span>✳</span></div><div className="showcase-metrics"><div><small>Documents</small><strong>128</strong><span>dans votre espace</span></div><div><small>Contacts</small><strong>34</strong><span>clients et fournisseurs</span></div><div><small>À suivre</small><strong>03</strong><span>opérations en cours</span></div></div><div className="showcase-detail"><div className="showcase-chart"><div><strong>Votre activité</strong><small>6 derniers mois</small></div><svg viewBox="0 0 300 90" preserveAspectRatio="none"><path d="M0 76 C35 75 42 64 67 65 S103 39 130 48 163 42 183 34 224 43 241 23 278 28 300 8" fill="none" stroke="currentColor" strokeWidth="3" vectorEffect="non-scaling-stroke"/></svg><div className="showcase-chart-labels"><span>JAN</span><span>FÉV</span><span>MAR</span><span>AVR</span><span>MAI</span><span>JUIN</span></div></div><div className="showcase-tasks"><strong>À retrouver</strong><p><i/> Documents</p><p><i/> Factures</p><p><i/> Contacts</p></div></div></div></div>
        </div>
      </div>
      <div className="showcase-float showcase-float-a" aria-hidden="true"><span>✓</span><div><strong>Bien organisé</strong><small>Tout à sa place</small></div></div>
      <div className="showcase-float showcase-float-b" aria-hidden="true"><span>✳</span><div><strong>Une seule plateforme</strong><small>Pour vos opérations</small></div></div>
      <figcaption>Illustration · données fictives</figcaption>
    </figure>
  );
}

export default function HomePage() {
  const publicOrigin = getPublicOrigin();
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${publicOrigin}/#organization`,
        name: "PACTORA",
        url: publicOrigin,
        logo: { "@type": "ImageObject", url: `${publicOrigin}/brand/symbols/pactora-symbol.svg` },
        description: "PACTORA réunit documents, facturation, trésorerie, contrats et collaboration dans un espace de travail sécurisé pour les organisations.",
      },
      {
        "@type": "WebSite",
        "@id": `${publicOrigin}/#website`,
        url: publicOrigin,
        name: "PACTORA",
        publisher: { "@id": `${publicOrigin}/#organization` },
        inLanguage: ["fr", "en"],
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${publicOrigin}/#software`,
        name: "PACTORA",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web browser",
        url: publicOrigin,
        publisher: { "@id": `${publicOrigin}/#organization` },
        description: "Une plateforme de gestion qui réunit documents, facturation, trésorerie, contrats et collaboration.",
      },
    ],
  };

  return (
    <main className="pactora-home">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }} />
      <div className="home-wrap">
        <header className="home-header">
          <Link className="home-brand" href="/" aria-label="PACTORA, accueil"><PactoraMark size={42} animated /><span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span></Link>
          <nav className="home-nav" aria-label="Navigation principale"><Link href="#plateforme">La plateforme</Link><Link href="#approche">Notre approche</Link></nav>
          <div className="home-header-actions"><ThemeSwitch/><Link className="home-login" href="/demo">Essayer la démo</Link><Link className="home-login" href="/auth/sign-in">Connexion</Link><Link className="home-header-cta" href="/auth/sign-up">Créer un espace <span aria-hidden="true">↗</span></Link></div>
        </header>
        <section className="home-hero">
          <div className="home-hero-copy"><p className="home-kicker"><span/> UNE PLATEFORME, TOUTES VOS OPÉRATIONS</p><h1>Votre activité,<br/><span>en harmonie.</span></h1><p className="home-lead">Documents, facturation, relations et engagements : réunissez l’essentiel de votre travail dans un espace pensé pour avancer ensemble.</p><div className="home-actions"><Link className="home-primary" href="/auth/sign-up">Créer mon espace <span aria-hidden="true">↗</span></Link><Link className="home-secondary" href="/demo">Explorer la démo interactive <span aria-hidden="true">↗</span></Link></div><div className="home-assurance"><span><i>✓</i> Organisé par espace</span><span><i>✓</i> Pensé pour vos équipes</span></div></div>
          <DashboardPreview />
        </section>
        <section className="home-modules" id="plateforme"><div className="home-section-head"><div><p className="home-kicker"><span/> L’ÉCOSYSTÈME PACTORA</p><h2>Chaque opération<br/><em>trouve sa place.</em></h2></div><p>Une vision commune pour vos documents, vos relations et vos activités, aujourd’hui et demain.</p></div><p className="home-roadmap-note"><strong>EN DÉVELOPPEMENT</strong> — Certains modules sont encore en cours de finalisation. <strong>EN PROJET</strong> — Les extensions à venir sont une feuille de route et ne sont pas présentées comme des fonctions déjà disponibles.</p><div className="home-module-grid">{modules.map(module => <article className="home-module" key={module.number}><div className="home-module-top"><span className="home-module-icon"><ModuleIcon name={module.icon}/></span><span>{module.number} / 06</span></div><h3>{module.title}</h3><p>{module.description}</p><small>{module.detail}</small></article>)}</div></section>
        <section className="home-approach" id="approche"><div><p className="home-kicker"><span/> NOTRE APPROCHE</p><h2>Plus de clarté.<br/><em>Plus de possibilités.</em></h2><p>PACTORA se construit autour d’une idée simple : vos outils devraient travailler ensemble, pour que vous puissiez vous concentrer sur ce qui compte.</p></div><div className="home-values"><div><span>01</span><strong>Un espace structuré</strong><p>Retrouvez vos opérations dans un environnement commun.</p></div><div><span>02</span><strong>Une collaboration maîtrisée</strong><p>Organisez les accès selon les besoins de votre équipe.</p></div><div><span>03</span><strong>Une plateforme évolutive</strong><p>Des outils conçus pour accompagner la suite de votre parcours.</p></div></div></section>
        <footer className="home-footer"><Link className="home-brand" href="/"><PactoraMark size={34}/><span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span></Link><span>Conçu pour faire avancer vos idées.</span><span>© {new Date().getFullYear()} PACTORA</span></footer>
      </div>
    </main>
  );
}
