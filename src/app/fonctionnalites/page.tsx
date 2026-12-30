import "./features.css";
import type { Metadata } from "next";
import Link from "next/link";
import { PactoraMark } from "../pactora-mark";
import { ThemeSwitch } from "../app/theme-switch";

export const metadata: Metadata = {
  title: "Fonctionnalités",
  description: "Découvrez les grands domaines couverts par PACTORA : documents, ventes, finances, achats, contrats et pilotage.",
  alternates: { canonical: "/fonctionnalites" },
  openGraph: {
    title: "Les fonctionnalités de PACTORA",
    description: "Documents, ventes, finances, achats, contrats et pilotage dans un environnement de travail commun.",
    type: "website",
  },
};

const domains = [
  {
    number: "01",
    eyebrow: "ORGANISER",
    title: "Documents & coffre",
    intro: "Rassemblez les documents de travail et gardez une vue structurée sur les dossiers de votre organisation.",
    items: ["Coffre documentaire et classement", "Gestion des versions et pièces justificatives", "Import, consultation et export de documents", "Partage contrôlé et éléments de preuve"],
  },
  {
    number: "02",
    eyebrow: "COMMERCIALISER",
    title: "Ventes & facturation",
    intro: "Suivez les échanges commerciaux et les pièces qui accompagnent chaque opération.",
    items: ["Devis, factures et reçus", "Contacts et suivi de la relation client", "Paiements, remboursements et rapprochements", "Relances et suivi des créances"],
  },
  {
    number: "03",
    eyebrow: "PILOTER",
    title: "Comptabilité & trésorerie",
    intro: "Donnez de la visibilité aux mouvements financiers, aux justificatifs et aux engagements.",
    items: ["Dépenses et justificatifs", "Budgets et comptes", "Suivi des règlements", "Indicateurs et rapprochements financiers"],
  },
  {
    number: "04",
    eyebrow: "APPROVISIONNER",
    title: "Achats & fournisseurs",
    intro: "Structurez les demandes d’achat et les échanges avec les partenaires de votre organisation.",
    items: ["Fournisseurs et consultations", "Demandes et bons de commande", "Réceptions et suivi des opérations", "Portail et échanges fournisseurs"],
  },
  {
    number: "05",
    eyebrow: "ENGAGER",
    title: "Contrats & signatures",
    intro: "Préparez les engagements, suivez les circuits de validation et conservez les traces associées.",
    items: ["Gestion des contrats et documents associés", "Circuits de signature", "Signature et vérification de preuves", "Partage et vérification de documents signés"],
  },
  {
    number: "06",
    eyebrow: "FAIRE ÉVOLUER",
    title: "Pilotage, studios & automatisations",
    intro: "Des outils complémentaires pour créer, analyser et organiser le travail au même endroit.",
    items: ["Tableaux de bord et visualisations", "Studios de création documentaire", "Outils de conception et de traitement", "Workflows, API et extensions de plateforme"],
  },
];

export default function FeaturesPage() {
  return (
    <>
    <a className="features-skip-link" href="#features-main">Passer au contenu</a>
    <main className="features-page" id="features-main" tabIndex={-1}>
      <div className="features-shell">
        <header className="features-header">
          <Link href="/" className="features-brand" aria-label="PACTORA, accueil"><PactoraMark size={38}/><span>PACTORA<small>ONE PLATFORM. EVERY OPERATION.</small></span></Link>
          <nav aria-label="Navigation des fonctionnalités"><Link href="/">Accueil</Link><Link href="/demo">Démonstration</Link><Link href="/auth/sign-in">Connexion</Link><Link className="features-nav-cta" href="/auth/sign-up">Créer un espace ↗</Link><ThemeSwitch /></nav>
        </header>

        <section className="features-hero">
          <p className="features-kicker"><span/> L’ÉCOSYSTÈME PACTORA</p>
          <h1>Les outils essentiels.<br/><em>Un environnement commun.</em></h1>
          <p>PACTORA rassemble les grands domaines de la gestion d’une organisation : documents, ventes, finances, achats, engagements et pilotage. L’objectif est de réduire la dispersion des outils et de rendre les opérations plus lisibles.</p>
          <div className="features-hero-actions"><Link href="/demo" className="features-primary">Explorer la démonstration ↗</Link><Link href="/auth/sign-up" className="features-secondary">Créer mon espace</Link></div>
          <div className="features-index"><span>06 DOMAINES</span><span>UN ESPACE DE TRAVAIL</span><span>UNE PLATEFORME ÉVOLUTIVE</span></div>
        </section>

        <section className="features-grid-section" aria-label="Domaines fonctionnels de PACTORA">
          {domains.map((domain) => (
            <article className="features-domain" key={domain.number}>
              <div className="features-domain-top"><span>{domain.number}</span><small>{domain.eyebrow}</small></div>
              <h2>{domain.title}</h2>
              <p className="features-domain-intro">{domain.intro}</p>
              <ul>{domain.items.map((item) => <li key={item}><span aria-hidden="true">↗</span>{item}</li>)}</ul>
            </article>
          ))}
        </section>

        <section className="features-principles">
          <div><p className="features-kicker"><span/> NOTRE ENGAGEMENT DE CONCEPTION</p><h2>Une plateforme utile<br/><em>doit rester compréhensible.</em></h2></div>
          <div className="features-principle-list">
            <article><b>01</b><div><strong>Une organisation claire</strong><p>Les espaces, les dossiers et les responsabilités doivent rester faciles à comprendre.</p></div></article>
            <article><b>02</b><div><strong>Des accès maîtrisés</strong><p>Les droits doivent correspondre aux rôles et aux besoins de chaque utilisateur.</p></div></article>
            <article><b>03</b><div><strong>Une progression transparente</strong><p>Les fonctionnalités disponibles, en finalisation ou prévues doivent être distinguées sans ambiguïté dans le produit.</p></div></article>
          </div>
        </section>

        <section className="features-note">
          <p><strong>À propos de la disponibilité :</strong> ce catalogue décrit le périmètre fonctionnel de PACTORA. La disponibilité de chaque outil peut dépendre de la version, de la formule, des droits de l’espace et de l’état de finalisation du module. Les fonctions non ouvertes ne doivent pas être considérées comme disponibles à la souscription.</p>
          <Link href="/demo">Voir la démonstration interactive ↗</Link>
        </section>

        <footer className="features-footer"><Link href="/">PACTORA</Link><span>Conçu par Denix Production.</span><Link href="/#denix">À propos de Denix Production</Link><span>© {new Date().getFullYear()} PACTORA</span></footer>
      </div>
    </main>
    </>
  );
}
