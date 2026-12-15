import Link from "next/link";
import { PactoraMark } from "./pactora-mark";

const modules = [
  { number: "01", title: "Documents", description: "Créez, importez, classez et retrouvez vos documents professionnels.", meta: "Création · Versions · Coffre privé" },
  { number: "02", title: "Ventes & facturation", description: "Du devis au règlement, avec un suivi commercial cohérent.", meta: "Devis · Factures · Paiements" },
  { number: "03", title: "Relations", description: "Centralisez les informations de vos clients et fournisseurs.", meta: "Contacts · Historique · Activité" },
  { number: "04", title: "Contrats", description: "Suivez les engagements, livrables et échéances importantes.", meta: "Clauses · Obligations · Preuves" },
  { number: "05", title: "Signatures", description: "Préparez des parcours de signature et suivez leur progression.", meta: "Signataires · Relances · Traçabilité" },
  { number: "06", title: "Automatisations", description: "Réduisez les tâches répétitives avec des règles contrôlées.", meta: "Déclencheurs · Actions · Journal" },
];

const principles = ["Vos données restent cloisonnées par organisation", "Chaque opération importante est traçable", "Les automatismes restent sous contrôle humain"];

function DashboardPreview() {
  return (
    <div className="product-preview" aria-label="Aperçu illustratif de l'espace de travail PACTORA">
      <div className="preview-window">
        <div className="preview-topline"><span /><span /><span /><small>PACTORA / ESPACE DE TRAVAIL</small><b>•••</b></div>
        <div className="preview-layout">
          <aside className="preview-sidebar">
            <div className="preview-brand"><PactoraMark size={24} /><b>PACTORA</b></div>
            {["Vue d’ensemble", "Documents", "Facturation", "Contacts", "Contrats", "Signatures"].map((item, index) => (
              <div className={index === 0 ? "preview-nav-item is-active" : "preview-nav-item"} key={item}><i>{["⌂", "▤", "▧", "◉", "▱", "✳"][index]}</i>{item}</div>
            ))}
            <div className="preview-sidebar-foot">ESPACE PROFESSIONNEL</div>
          </aside>
          <div className="preview-main">
            <div className="preview-greeting"><div><span>VOTRE ACTIVITÉ · AUJOURD’HUI</span><h3>Bonjour, bienvenue.</h3><p>Voici ce qui mérite votre attention.</p></div><div className="preview-avatar">D</div></div>
            <div className="preview-metrics">
              <div><span>Documents</span><strong>128</strong><small>+12 ce mois</small></div>
              <div><span>Clients actifs</span><strong>34</strong><small>4 nouveaux</small></div>
              <div><span>À encaisser</span><strong>2,4 M</strong><small>FCFA · en attente</small></div>
            </div>
            <div className="preview-bottom">
              <div className="preview-activity"><div className="preview-section-title">Activité récente <span>Voir tout ↗</span></div>{["Facture FAC-2026-008 · envoyée", "Devis DEV-2026-014 · en attente", "Document · ajouté au coffre"].map((item, i) => <div className="preview-activity-row" key={item}><span className={`activity-dot activity-dot-${i}`} />{item}<small>{["09:42", "Hier", "Hier"][i]}</small></div>)}</div>
              <div className="preview-deadline"><div className="preview-section-title">À suivre</div><strong>03</strong><p>Échéances cette semaine</p><div className="preview-progress"><span /></div><small>2 actions à traiter</small></div>
            </div>
          </div>
        </div>
      </div>
      <div className="preview-float preview-float--one"><span className="float-check">✓</span><div><b>Document sécurisé</b><small>Version enregistrée</small></div></div>
      <div className="preview-float preview-float--two"><span className="float-sign">✳</span><div><b>Signature suivie</b><small>Parcours en cours</small></div></div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="page-shell landing-v2">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="PACTORA accueil">
          <PactoraMark size={39} /><span>PACTORA</span>
        </Link>
        <nav className="landing-nav">
          <Link href="#modules">Plateforme</Link>
          <Link href="#principles">Sécurité</Link>
          <Link href="/demo">Voir la démo</Link>
          <Link href="/auth/sign-in">Connexion</Link>
          <Link className="landing-signup" href="/auth/sign-up">Créer un espace <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>

      <section className="hero hero-v2">
        <div className="hero-copy-column">
          <p className="eyebrow"><span className="status-dot" /> L’ESPACE DE TRAVAIL QUI RELIE VOS OPÉRATIONS</p>
          <h1>Le travail avance mieux quand <span>tout est relié.</span></h1>
          <p className="hero-copy">Documents, ventes, relations clients et engagements réunis dans un environnement unique. Une structure claire pour garder la maîtrise de chaque opération.</p>
          <div className="hero-actions">
            <Link className="primary-link" href="/auth/sign-up">Créer mon espace <span aria-hidden="true">↗</span></Link>
            <Link className="secondary-link" href="/demo">Découvrir la démo <span aria-hidden="true">↗</span></Link>
          </div>
          <div className="hero-proof"><span><i /> Cloisonnement des organisations</span><span><i /> Historique des opérations</span></div>
        </div>
        <DashboardPreview />
        <div className="hero-index" aria-hidden="true">P / 001 — WORKSPACE</div>
      </section>

      <section className="modules-section modules-v2" id="modules">
        <div className="section-heading">
          <div><p className="eyebrow">UN ÉCOSYSTÈME, PAS UNE COLLECTION D’OUTILS</p><h2>Chaque opération trouve sa place.</h2></div>
          <p className="section-aside">Une architecture commune, des modules spécialisés et des données qui restent cohérentes d’un espace à l’autre.</p>
        </div>
        <div className="module-grid">
          {modules.map((module) => (
            <article className="module-card" key={module.number}>
              <span className="module-number">{module.number}</span>
              <div><h3>{module.title}</h3><p>{module.description}</p><small>{module.meta}</small></div>
              <span className="module-arrow" aria-hidden="true">↗</span>
            </article>
          ))}
        </div>
      </section>

      <section className="principles principles-v2" id="principles">
        <div><p className="eyebrow">CONÇU POUR INSPIRER CONFIANCE</p><h2>De la clarté dans les opérations.<br />De la maîtrise dans les décisions.</h2></div>
        <div className="principle-list">{principles.map((principle, index) => <div className="principle" key={principle}><span>0{index + 1}</span>{principle}</div>)}</div>
      </section>

      <footer className="footer">
        <Link className="wordmark footer-brand" href="/"><PactoraMark size={30} /><span>PACTORA</span></Link>
        <span>ONE PLATFORM. EVERY OPERATION.</span>
        <span>© {new Date().getFullYear()} PACTORA</span>
      </footer>
    </main>
  );
}
