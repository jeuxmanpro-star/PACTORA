import Link from "next/link";

const modules = [
  { number: "01", title: "Documents", description: "Créez, organisez et retrouvez vos documents professionnels." },
  { number: "02", title: "Gestion commerciale", description: "Devis, factures, clients et suivi des paiements." },
  { number: "03", title: "Contrats & engagements", description: "Obligations, livrables, échéances et preuves." },
  { number: "04", title: "Signatures", description: "Préparez des parcours de signature traçables." },
];

const principles = ["Sécurité dès la conception", "Historique et traçabilité", "Données cloisonnées par organisation"];

export default function HomePage() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="PACTORA accueil">
          <span className="wordmark-mark">P</span>
          <span>PACTORA</span>
        </Link>
        <nav className="landing-nav"><Link href="/auth/sign-in">Connexion</Link><Link className="landing-signup" href="/auth/sign-up">Créer un compte <span aria-hidden="true">↗</span></Link></nav>
      </header>

      <section className="hero">
        <p className="eyebrow"><span className="status-dot" /> PLATEFORME EN CONSTRUCTION</p>
        <h1>Tout votre travail.<br /><span>Un seul espace.</span></h1>
        <p className="hero-copy">
          Documents, opérations commerciales et engagements réunis dans un environnement
          structuré, sécurisé et conçu pour évoluer avec votre activité.
        </p>
        <div className="hero-actions">
          <Link className="primary-link" href="/auth/sign-up">Commencer avec PACTORA <span aria-hidden="true">↗</span></Link>
          <span className="hero-caption">Une base solide. Des opérations maîtrisées.</span>
        </div>
        <div className="hero-index" aria-hidden="true">P / 001</div>
      </section>

      <section className="modules-section" id="modules">
        <div className="section-heading">
          <div><p className="eyebrow">ÉCOSYSTÈME PACTORA</p><h2>Un système. Plusieurs métiers.</h2></div>
          <p className="section-aside">Les modules seront activés progressivement, sur une architecture commune.</p>
        </div>
        <div className="module-grid">
          {modules.map((module) => (
            <article className="module-card" key={module.number}>
              <span className="module-number">{module.number}</span>
              <div><h3>{module.title}</h3><p>{module.description}</p></div>
              <span className="module-arrow" aria-hidden="true">↗</span>
            </article>
          ))}
        </div>
      </section>

      <section className="principles">
        <p className="eyebrow">NOS FONDATIONS</p>
        <div className="principle-list">
          {principles.map((principle, index) => (
            <div className="principle" key={principle}><span>0{index + 1}</span>{principle}</div>
          ))}
        </div>
      </section>

      <footer className="footer">
        <Link className="wordmark footer-brand" href="/"><span className="wordmark-mark">P</span><span>PACTORA</span></Link>
        <span>ONE PLATFORM. EVERY OPERATION.</span>
        <span>© {new Date().getFullYear()} PACTORA</span>
      </footer>
    </main>
  );
}
