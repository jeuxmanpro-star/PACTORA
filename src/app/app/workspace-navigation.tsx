"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { matchesWorkspaceNavigationQuery, normalizeWorkspaceSearchText } from "@/lib/workspace-navigation-search";
import Link from "next/link";

type NavigationItem = {
  label: string;
  href: string;
  key: string;
  icon: ReactNode;
};
type NavigationGroup = { label: string; items: NavigationItem[] };

const navigationAliases: Record<string, string[]> = {
  overview: ["accueil", "dashboard", "tableau de bord", "home"],
  personal: ["coffre personnel", "mes documents"],
  personalFinance: ["budget personnel", "depenses personnelles"],
  analytics: ["rapports", "statistiques", "indicateurs", "reporting"],
  files: ["fichier", "pdf", "coffre", "archivage"],
  contacts: ["client", "fournisseur", "carnet d'adresses"],
  crm: ["prospect", "lead", "opportunite", "vente"],
  contracts: ["juridique", "engagement", "echeance"],
  procurement: ["achat", "commande", "reception fournisseur"],
  communications: ["message", "email", "courrier"],
  receipts: ["recu", "quittance", "preuve de paiement"],
  expenses: ["frais", "depense", "note de frais"],
  budgets: ["enveloppe", "prevision budgetaire"],
  cash: ["banque", "caisse", "encaissement", "decaissement", "tresorerie"],
  receivables: ["impaye", "retard", "relance", "facture a encaisser"],
  accounting: ["comptabilite", "journal", "ecriture comptable", "grand livre"],
  marketplace: ["extension", "plugin", "modele", "boutique"],
  pdf: ["fusion pdf", "editeur pdf", "outils pdf"],
  pdfOcr: ["reconnaissance de texte", "extraction texte"],
  sign: ["signature electronique", "signer", "paraphe"],
  qrStudio: ["qr", "code qr"],
  barcodeStudio: ["code barre", "ean"],
  forms: ["sondage", "collecte", "questionnaire"],
  automations: ["workflow", "regle", "declencheur"],
  activity: ["audit", "historique", "preuve"],
  team: ["membre", "role", "permission", "utilisateur"],
  subscription: ["facturation abonnement", "offre", "plan"],
  settings: ["configuration", "preference"],
};

export function WorkspaceNavigation({
  groups,
  active,
}: {
  groups: NavigationGroup[];
  active: string;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  const visibleGroups = useMemo(
    () => groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          matchesWorkspaceNavigationQuery(item.label, normalizedQuery, navigationAliases[item.key]),
        ),
      }))
      .filter((group) => group.items.length > 0),
    [groups, normalizedQuery],
  );
  const resultCount = visibleGroups.reduce((count, group) => count + group.items.length, 0);

  useEffect(() => {
    const focusNavigationSearch = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role=dialog]"))) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", focusNavigationSearch);
    return () => window.removeEventListener("keydown", focusNavigationSearch);
  }, []);

  return (
    <>
      <div className="workspace-nav-search">
        <label className="workspace-nav-search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.2 4.2" /></svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un module…"
            aria-label="Rechercher un module dans la navigation"
            aria-keyshortcuts="/"
            aria-controls="workspace-navigation-results"
            autoComplete="off"
            spellCheck={false}
            onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); } }}
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Effacer la recherche">×</button>
          ) : <kbd>/</kbd>}
        </label>
        {normalizedQuery ? (
          <p className="workspace-nav-search-count" role="status">
            {resultCount} module{resultCount > 1 ? "s" : ""} trouvé{resultCount > 1 ? "s" : ""}
          </p>
        ) : null}
      </div>
      <nav id="workspace-navigation-results" className="workspace-navigation" aria-label="Navigation principale">
        {visibleGroups.map((group) => (
          <details
            className="workspace-nav-group"
            key={group.label}
            open={Boolean(normalizedQuery) || group.items.some((item) => active === item.key)}
          >
            <summary className="workspace-nav-group-toggle">
              {group.label}<span aria-hidden="true">⌄</span>
            </summary>
            {group.items.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                className={active === item.key ? "workspace-nav-link is-active" : "workspace-nav-link"}
                aria-current={active === item.key ? "page" : undefined}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  if (window.matchMedia("(max-width: 680px)").matches) {
                    event.currentTarget.closest(".workspace-nav-disclosure")?.removeAttribute("open");
                  }
                }}
              >
                <span className="workspace-nav-icon">{item.icon}</span>{item.label}
              </Link>
            ))}
          </details>
        ))}
        {normalizedQuery && resultCount === 0 ? (
          <p className="workspace-nav-no-results">Aucun module ne correspond à « {query.trim()} ».</p>
        ) : null}
      </nav>
    </>
  );
}
