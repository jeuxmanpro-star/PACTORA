"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { PactoraMark } from "@/app/pactora-mark";

type DemoDocument = { number: string; kind: string; client: string; date: string; amount: string; status: string };

const initialDocuments: DemoDocument[] = [
  { number: "FAC-2026-008", kind: "Facture", client: "Entreprise Wendpanga", date: "16 déc. 2026", amount: "485 000 FCFA", status: "Envoyée" },
  { number: "DEV-2026-014", kind: "Devis", client: "Atelier Kaboré", date: "15 déc. 2026", amount: "275 000 FCFA", status: "En attente" },
  { number: "FAC-2026-007", kind: "Facture", client: "Bâtir Afrique", date: "12 déc. 2026", amount: "1 250 000 FCFA", status: "Payée" },
];
const nav = ["Vue d’ensemble", "Factures & devis", "Clients & fournisseurs", "Dépenses", "Trésorerie", "Contrats", "Coffre documentaire", "Tâches", "Automatisations", "Signatures", "Rapports"];

export function DemoWorkspace() {
  const [active, setActive] = useState(nav[0]);
  const [documents, setDocuments] = useState(initialDocuments);
  const [showForm, setShowForm] = useState(false);
  const [client, setClient] = useState("Nouveau client");
  const [amount, setAmount] = useState("150000");
  const [notice, setNotice] = useState("");
  const total = useMemo(() => documents.length, [documents]);

  function createDemoDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return;
    setDocuments((items) => [{ number: `DEV-DEMO-${String(items.length + 1).padStart(3, "0")}`, kind: "Devis", client, date: "Aujourd’hui", amount: `${value.toLocaleString("fr-FR")} FCFA`, status: "Brouillon (démo)" }, ...items]);
    setShowForm(false);
    setNotice("Devis de démonstration ajouté. Aucune donnée réelle n’a été enregistrée.");
  }

  return (
    <main className="demo-frame">
      <aside className="demo-sidebar">
        <Link href="/" className="demo-brand"><PactoraMark size={34} /><strong>PACTORA</strong></Link>
        <div className="demo-mode-label">ESPACE DE DÉMONSTRATION</div>
        <nav aria-label="Navigation de démonstration">
          {nav.map((item, index) => <button key={item} onClick={() => { setActive(item); setNotice(""); }} className={active === item ? "demo-nav-item active" : "demo-nav-item"}><span>{["⌂","▤","◉","↘","◈","▱","▣","☷","⌘","✳","▥"][index]}</span>{item}</button>)}
        </nav>
        <div className="demo-sidebar-bottom"><span className="demo-status-dot" /> Données fictives · Mode lecture</div>
      </aside>
      <section className="demo-main">
        <header className="demo-topbar">
          <div><span>PACTORA</span><i>/</i><strong>{active}</strong></div>
          <div className="demo-top-actions"><span className="demo-pill">DÉMONSTRATION</span><Link href="/auth/sign-up">Créer mon compte ↗</Link></div>
        </header>
        <div className="demo-content">
          <div className="demo-banner"><strong>Vous explorez Pactora.</strong><span>Les informations affichées sont fictives. Les actions sont simulées et n’affectent aucune donnée réelle.</span></div>
          <div className="demo-heading"><div><p className="eyebrow">ESPACE DE TRAVAIL · DÉCEMBRE 2026</p><h1>{active === nav[0] ? "Bonjour, bienvenue." : active}</h1><p>Un aperçu interactif de votre environnement de gestion.</p></div><button className="demo-primary" onClick={() => { setShowForm(true); setNotice(""); }}>＋ Créer un devis</button></div>
          {notice && <p className="demo-notice" role="status">{notice}</p>}
          {active === nav[0] || active === nav[1] ? <>
            <div className="demo-metrics">
              <article><span>Chiffre d’affaires encaissé</span><strong>4 850 000 <small>FCFA</small></strong><em>+12,8 % ce mois</em></article>
              <article><span>Factures en attente</span><strong>2 435 000 <small>FCFA</small></strong><em>5 documents à suivre</em></article>
              <article><span>Clients actifs</span><strong>34</strong><em>4 nouveaux ce mois</em></article>
              <article><span>Documents créés</span><strong>{128 + documents.length - initialDocuments.length}</strong><em>Sur les 30 derniers jours</em></article>
            </div>
            {showForm && <form className="demo-create-form" onSubmit={createDemoDocument}><div><strong>Nouveau devis de démonstration</strong><button type="button" onClick={() => setShowForm(false)} aria-label="Fermer">×</button></div><label>Nom du client<input value={client} onChange={(e) => setClient(e.target.value)} required /></label><label>Montant (FCFA)<input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label><button className="demo-primary" type="submit">Ajouter à la démonstration</button></form>}
            <section className="demo-panel"><div className="demo-panel-heading"><div><p className="eyebrow">SUIVI COMMERCIAL</p><h2>Documents récents</h2></div><span>{total} affichés</span></div><div className="demo-table-wrap"><table className="demo-table"><thead><tr><th>Référence</th><th>Type</th><th>Client</th><th>Date</th><th>Montant</th><th>Statut</th></tr></thead><tbody>{documents.map((doc) => <tr key={doc.number}><td><strong>{doc.number}</strong></td><td>{doc.kind}</td><td>{doc.client}</td><td>{doc.date}</td><td>{doc.amount}</td><td><span className="demo-doc-status">{doc.status}</span></td></tr>)}</tbody></table></div></section>
            <div className="demo-lower-grid"><section className="demo-panel"><div className="demo-panel-heading"><div><p className="eyebrow">ACTIVITÉ</p><h2>Évolution mensuelle</h2></div><span>6 derniers mois</span></div><div className="demo-bars">{[38,54,46,72,61,88].map((height, i) => <div key={i}><span style={{height: `${height}%`}} /><small>{["Juil","Août","Sept","Oct","Nov","Déc"][i]}</small></div>)}</div></section><section className="demo-panel"><div className="demo-panel-heading"><div><p className="eyebrow">À NE PAS OUBLIER</p><h2>Échéances</h2></div><span>Cette semaine</span></div><ul className="demo-deadlines"><li><span className="demo-deadline-dot" /><div><strong>Relancer le devis DEV-014</strong><small>Atelier Kaboré · Demain</small></div></li><li><span className="demo-deadline-dot warning" /><div><strong>Renouvellement contrat</strong><small>Bâtir Afrique · 20 décembre</small></div></li><li><span className="demo-deadline-dot" /><div><strong>Valider une dépense</strong><small>Fournitures · 21 décembre</small></div></li></ul></section></div>
          </> : <section className="demo-panel demo-module-panel"><p className="eyebrow">APERÇU DU MODULE</p><h2>{active}</h2><p>Ce module fait partie de l’environnement Pactora. Cette démonstration présente son emplacement et son parcours général ; les opérations connectées seront disponibles après configuration et connexion à un espace réel.</p><div className="demo-module-cards"><article><strong>Vue centralisée</strong><span>Retrouvez les éléments essentiels de ce module.</span></article><article><strong>Suivi & historique</strong><span>Visualisez les statuts et les actions importantes.</span></article><article><strong>Actions contrôlées</strong><span>Les opérations réelles nécessitent un compte authentifié.</span></article></div></section>}
          <footer className="demo-footer"><span>PACTORA · DÉMONSTRATION INTERACTIVE</span><Link href="/auth/sign-up">Créer un compte pour commencer ↗</Link></footer>
        </div>
      </section>
    </main>
  );
}
