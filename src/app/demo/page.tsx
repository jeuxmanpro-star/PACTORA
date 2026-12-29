"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PactoraMark } from "@/app/pactora-mark";
import "@/app/demo-accessibility.css";

type ModuleKey = "overview" | "invoices" | "contacts" | "documents" | "signatures" | "contracts";

const navigation: { key: ModuleKey; label: string; icon: string }[] = [
  { key: "overview", label: "Vue d’ensemble", icon: "⌂" },
  { key: "invoices", label: "Facturation", icon: "▤" },
  { key: "contacts", label: "Contacts", icon: "◉" },
  { key: "documents", label: "Documents", icon: "▧" },
  { key: "signatures", label: "Signatures", icon: "✳" },
  { key: "contracts", label: "Contrats", icon: "▱" },
];

const invoices = [
  { id: "FAC-2026-018", client: "Kaya Distribution", date: "12 déc. 2026", amount: "485 000 FCFA", status: "Payée" },
  { id: "FAC-2026-017", client: "Atelier Wendpanga", date: "10 déc. 2026", amount: "275 000 FCFA", status: "En attente" },
  { id: "FAC-2026-016", client: "Sahel Services", date: "08 déc. 2026", amount: "125 500 FCFA", status: "En retard" },
];

const contacts = [
  { name: "Kaya Distribution", type: "Client", detail: "contact@kaya.example", initials: "KD" },
  { name: "Atelier Wendpanga", type: "Client", detail: "bonjour@wendpanga.example", initials: "AW" },
  { name: "Sahel Services", type: "Fournisseur", detail: "admin@sahel.example", initials: "SS" },
];

export default function DemoPage() {
  const [active, setActive] = useState<ModuleKey>("overview");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [demoInvoices, setDemoInvoices] = useState(invoices);
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const title = navigation.find((item) => item.key === active)?.label ?? "Vue d’ensemble";
  const filteredInvoices = useMemo(() => demoInvoices.filter((invoice) => `${invoice.id} ${invoice.client}`.toLowerCase().includes(search.toLowerCase())), [demoInvoices, search]);

  useEffect(() => {
    if (!createInvoiceOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setCreateInvoiceOpen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [createInvoiceOpen]);

  function simulate(action: string) {
    setNotice(action + " — action simulée dans le mode démonstration. Aucune donnée réelle n’a été créée.");
  }

  return (
    <main className="demo-frame">
      <aside className="demo-sidebar">
        <Link href="/" className="demo-brand"><PactoraMark size={34} /><span>PACTORA</span></Link>
        <div className="demo-workspace-switch"><span className="demo-workspace-avatar">A</span><span><small>ESPACE DE DÉMONSTRATION</small><strong>Atelier Horizon</strong></span><b>⌄</b></div>
        <p className="demo-nav-caption">ESPACE DE TRAVAIL</p>
        <nav className="demo-nav" aria-label="Navigation de démonstration">
          {navigation.map((item) => (
            <button key={item.key} type="button" aria-label={item.label} aria-current={active === item.key ? "page" : undefined} onClick={() => { setActive(item.key); setNotice(""); }} className={active === item.key ? "is-active" : ""}>
              <span>{item.icon}</span>{item.label}{item.key === "invoices" ? <i>3</i> : null}
            </button>
          ))}
        </nav>
        <div className="demo-sidebar-bottom">
          <div className="demo-plan"><span>PACTORA</span><strong>Un espace. Toutes vos opérations.</strong><small>Environnement de démonstration</small></div>
          <Link href="/demo/atelier-commercial" className="demo-back-link">Atelier commercial ↗</Link>
          <Link href="/" className="demo-back-link">← Retour au site</Link>
        </div>
      </aside>

      <section className="demo-main">
        <header className="demo-topbar">
          <div className="demo-breadcrumb"><span>PACTORA</span><b>/</b><strong>{title}</strong></div>
          <div className="demo-top-actions"><span className="demo-demo-pill"><i /> MODE DÉMO</span><span className="demo-avatar">D</span></div>
        </header>
        <div className="demo-content">
          <div className="demo-notice"><span>APERÇU INTERACTIF</span> Vous explorez un environnement fictif. Les données et actions ne sont pas connectées à un compte réel.</div>
          {notice ? <div className="demo-feedback" role="status">{notice}<button type="button" onClick={() => setNotice("")} aria-label="Fermer">×</button></div> : null}
          {createInvoiceOpen ? (
            <div className="demo-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCreateInvoiceOpen(false); }}>
              <section className="demo-modal" role="dialog" aria-modal="true" aria-labelledby="demo-invoice-title" aria-describedby="demo-invoice-description">
                <div className="demo-panel-heading"><div><p className="demo-eyebrow">MODE DÉMONSTRATION</p><h2 id="demo-invoice-title">Créer une facture d’essai</h2></div><button type="button" onClick={() => setCreateInvoiceOpen(false)} aria-label="Fermer">×</button></div>
                <p className="demo-modal-copy" id="demo-invoice-description">Cette facture sera ajoutée uniquement à cet aperçu local. Aucun document réel ne sera émis.</p>
                <form className="demo-modal-form" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const client = String(form.get("client") ?? "").trim();
                  const amount = Number(form.get("amount"));
                  if (!client || !Number.isFinite(amount) || amount <= 0) return;
                  const invoice = {
                    id: `FAC-DÉMO-${String(demoInvoices.length + 1).padStart(3, "0")}`,
                    client,
                    date: new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(new Date()),
                    amount: `${new Intl.NumberFormat("fr-FR").format(amount)} FCFA`,
                    status: "Brouillon",
                  };
                  setDemoInvoices((current) => [invoice, ...current]);
                  setActive("invoices");
                  setSearch("");
                  setNotice("Facture d’essai ajoutée localement. Elle n’a pas été enregistrée sur les serveurs PACTORA.");
                  setCreateInvoiceOpen(false);
                }}>
                  <label>Nom du client<input name="client" minLength={2} maxLength={100} placeholder="Ex. Entreprise du Sahel" required autoFocus /></label>
                  <label>Montant (FCFA)<input name="amount" type="number" min="1" step="1" placeholder="250000" required /></label>
                  <div className="demo-modal-actions"><button type="button" onClick={() => setCreateInvoiceOpen(false)}>Annuler</button><button className="demo-primary-button" type="submit">Ajouter à la démo</button></div>
                </form>
              </section>
            </div>
          ) : null}

          {active === "overview" ? (
            <>
              <div className="demo-page-heading"><div><p className="demo-eyebrow">APERÇU DE VOTRE ACTIVITÉ</p><h1>Bonjour.</h1><p>Voici un aperçu de votre espace professionnel.</p></div><button className="demo-primary-button" onClick={() => simulate("Création de document")}>＋ Nouveau document</button></div>
              <div className="demo-stat-grid">
                <article><span>Chiffre d’affaires encaissé</span><strong>1 840 500 <small>FCFA</small></strong><em className="positive">↗ +12,8 % ce mois</em><div className="demo-sparkline"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div></article>
                <article><span>Factures en attente</span><strong>400 500 <small>FCFA</small></strong><em>2 factures à suivre</em><div className="demo-mini-bar"><i/></div></article>
                <article><span>Contacts actifs</span><strong>34</strong><em className="positive">+4 ce mois</em><div className="demo-avatar-stack"><i>K</i><i>A</i><i>S</i><b>+31</b></div></article>
                <article><span>Documents enregistrés</span><strong>128</strong><em>12 ajoutés ce mois</em><div className="demo-doc-indicator"><i>PDF</i><i>DOC</i><i>IMG</i><b>+125</b></div></article>
              </div>
              <div className="demo-overview-grid">
                <section className="demo-panel demo-recent-panel"><div className="demo-panel-heading"><div><p className="demo-eyebrow">SUIVI COMMERCIAL</p><h2>Factures récentes</h2></div><button onClick={() => setActive("invoices")}>Tout voir ↗</button></div><div className="demo-table-wrap" tabIndex={0} aria-label="Tableau des factures. Faites défiler horizontalement pour afficher toutes les colonnes."><table><thead><tr><th>RÉFÉRENCE</th><th>CLIENT</th><th>MONTANT</th><th>STATUT</th></tr></thead><tbody>{demoInvoices.slice(0, 3).map((invoice) => <tr key={invoice.id}><td>{invoice.id}</td><td>{invoice.client}</td><td>{invoice.amount}</td><td><span className={invoice.status === "Payée" ? "demo-status paid" : invoice.status === "En retard" ? "demo-status late" : "demo-status pending"}>{invoice.status}</span></td></tr>)}</tbody></table></div></section>
                <section className="demo-panel demo-activity-panel"><div className="demo-panel-heading"><div><p className="demo-eyebrow">JOURNAL</p><h2>Activité récente</h2></div><span className="demo-live-dot">Exemple</span></div><div className="demo-timeline"><div><i className="doc">▤</i><span><strong>Facture envoyée</strong><small>FAC-2026-018 · Kaya Distribution</small><time>Il y a 24 min</time></span></div><div><i className="sign">✳</i><span><strong>Signature demandée</strong><small>Contrat de prestation · 2 signataires</small><time>Il y a 2 h</time></span></div><div><i className="file">▧</i><span><strong>Document ajouté</strong><small>Conditions générales · PDF</small><time>Hier, 16:42</time></span></div></div></section>
              </div>
              <section className="demo-panel demo-shortcuts"><div><p className="demo-eyebrow">ACCÈS RAPIDE</p><h2>Que souhaitez-vous faire ?</h2></div><button onClick={() => {setActive("invoices");setNotice("");}}>＋ Créer une facture</button><button onClick={() => {setActive("contacts");setNotice("");}}>＋ Ajouter un contact</button><button onClick={() => {setActive("documents");setNotice("");}}>↑ Importer un document</button></section>
            </>
          ) : null}

          {active === "invoices" ? (
            <><div className="demo-page-heading"><div><p className="demo-eyebrow">GESTION COMMERCIALE</p><h1>Facturation</h1><p>Suivez vos devis, factures et règlements au même endroit.</p></div><button className="demo-primary-button" onClick={() => setCreateInvoiceOpen(true)}>＋ Créer une facture</button></div><div className="demo-stat-grid compact"><article><span>Total facturé</span><strong>2 640 500 <small>FCFA</small></strong></article><article><span>Encaissé</span><strong>1 840 500 <small>FCFA</small></strong></article><article><span>En attente</span><strong>400 500 <small>FCFA</small></strong></article><article><span>En retard</span><strong>125 500 <small>FCFA</small></strong></article></div><section className="demo-panel"><div className="demo-panel-heading"><div><p className="demo-eyebrow">TOUS LES DOCUMENTS</p><h2>Factures</h2></div><input className="demo-search" placeholder="Rechercher une facture…" value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className="demo-table-wrap" tabIndex={0} aria-label="Tableau des factures. Faites défiler horizontalement pour afficher toutes les colonnes."><table><thead><tr><th>RÉFÉRENCE</th><th>CLIENT</th><th>DATE</th><th>MONTANT</th><th>STATUT</th></tr></thead><tbody>{filteredInvoices.map((invoice) => <tr key={invoice.id}><td>{invoice.id}</td><td>{invoice.client}</td><td>{invoice.date}</td><td>{invoice.amount}</td><td><span className={invoice.status === "Payée" ? "demo-status paid" : invoice.status === "En retard" ? "demo-status late" : "demo-status pending"}>{invoice.status}</span></td></tr>)}</tbody></table>{filteredInvoices.length === 0 ? <p className="demo-empty">Aucune facture ne correspond à cette recherche.</p> : null}</div></section></>
          ) : null}

          {active === "contacts" ? (
            <><div className="demo-page-heading"><div><p className="demo-eyebrow">CARNET D’ADRESSES</p><h1>Contacts</h1><p>Une vue claire de vos clients et fournisseurs.</p></div><button className="demo-primary-button" onClick={() => simulate("Ajout de contact")}>＋ Nouveau contact</button></div><div className="demo-contact-grid">{contacts.map((contact) => <article className="demo-panel demo-contact-card" key={contact.name}><span className="demo-contact-avatar">{contact.initials}</span><div><h2>{contact.name}</h2><p>{contact.type}</p><small>{contact.detail}</small></div><button onClick={() => simulate("Ouverture de la fiche " + contact.name)}>↗</button></article>)}</div></>
          ) : null}

          {active === "documents" || active === "signatures" || active === "contracts" ? (
            <><div className="demo-page-heading"><div><p className="demo-eyebrow">ESPACE ORGANISÉ</p><h1>{title}</h1><p>{active === "documents" ? "Centralisez, classez et retrouvez vos documents importants." : active === "signatures" ? "Préparez et suivez vos parcours de signature." : "Gardez une vue claire sur vos engagements et échéances."}</p></div><button className="demo-primary-button" onClick={() => simulate(active === "documents" ? "Import de document" : active === "signatures" ? "Nouvelle demande de signature" : "Nouveau contrat")}>＋ {active === "documents" ? "Ajouter un document" : active === "signatures" ? "Demander une signature" : "Créer un contrat"}</button></div><section className="demo-panel demo-feature-panel"><div className="demo-feature-icon">{active === "documents" ? "▧" : active === "signatures" ? "✳" : "▱"}</div><p className="demo-eyebrow">APERÇU DU MODULE</p><h2>{active === "documents" ? "Votre coffre documentaire" : active === "signatures" ? "Vos signatures en un seul endroit" : "Vos engagements sous contrôle"}</h2><p>{active === "documents" ? "Classement, versions et accès organisés pour vos fichiers professionnels." : active === "signatures" ? "Suivez les signataires, les statuts et les éléments de preuve de vos demandes." : "Centralisez les contrats, les échéances et les obligations de chaque partie."}</p><div className="demo-feature-tags">{(active === "documents" ? ["Classement", "Versions", "Accès contrôlés"] : active === "signatures" ? ["Signataires", "Relances", "Traçabilité"] : ["Échéances", "Obligations", "Historique"]).map((tag) => <span key={tag}>{tag}</span>)}</div></section></>
          ) : null}
          <footer className="demo-footer"><span>PACTORA · ENVIRONNEMENT DE DÉMONSTRATION</span><span>Données fictives · Aucune opération réelle</span></footer>
        </div>
      </section>
    </main>
  );
}
