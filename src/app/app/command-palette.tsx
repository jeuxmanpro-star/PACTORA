"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { scoreWorkspaceCommandMatch } from "@/lib/workspace-navigation-search";

type CommandPaletteProps = {
  organizationId: string;
  canManageFinance?: boolean;
  canManageTeam?: boolean;
  canViewAudit?: boolean;
};

type CommandItem = {
  id: string;
  label: string;
  description: string;
  href: string;
  keywords: string[];
  group: string;
};

export function CommandPalette({
  organizationId,
  canManageFinance = false,
  canManageTeam = false,
  canViewAudit = false,
}: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const base = `/app/${organizationId}`;

  const commands = useMemo<CommandItem[]>(() => [
    { id: "home", label: "Vue d’ensemble", description: "Revenir au tableau de bord", href: base, keywords: ["accueil", "dashboard", "home"], group: "Navigation" },
    { id: "documents", label: "Documents & fichiers", description: "Retrouver les documents de l’organisation", href: `${base}/files`, keywords: ["fichier", "pdf", "document"], group: "Navigation" },
    { id: "contacts", label: "Clients et fournisseurs", description: "Accéder au carnet de contacts", href: `${base}#contacts`, keywords: ["client", "fournisseur", "crm"], group: "Navigation" },
    { id: "crm", label: "CRM commercial", description: "Suivre les relations et opportunités", href: `${base}/crm`, keywords: ["prospect", "lead", "vente"], group: "Navigation" },
    { id: "contracts", label: "Contrats", description: "Consulter les engagements", href: `${base}/contracts`, keywords: ["juridique", "clause", "échéance"], group: "Navigation" },
    { id: "procurement", label: "Achats", description: "Commandes et fournisseurs", href: `${base}/procurement`, keywords: ["achat", "commande", "réception"], group: "Navigation" },
    ...(canManageFinance ? [{ id: "cash", label: "Trésorerie", description: "Encaissements et décaissements", href: `${base}/cash`, keywords: ["banque", "caisse", "paiement"], group: "Finances" }] : []),
    { id: "expenses", label: "Dépenses", description: "Notes de frais et dépenses", href: `${base}/expenses`, keywords: ["frais", "dépense"], group: "Finances" },
    { id: "budgets", label: "Budgets", description: "Suivre les enveloppes budgétaires", href: `${base}/budgets`, keywords: ["budget", "plafond"], group: "Finances" },
    ...(canManageFinance ? [{ id: "receivables", label: "Créances & relances", description: "Suivre les factures à encaisser", href: `${base}/receivables`, keywords: ["impayé", "retard", "relance"], group: "Finances" }] : []),
    { id: "analytics", label: "Analyses", description: "Explorer les indicateurs de l’activité", href: `${base}/analytics`, keywords: ["rapport", "statistique", "chiffre"], group: "Pilotage" },
    { id: "tasks", label: "Tâches", description: "Voir les tâches de l’équipe", href: `${base}/tasks`, keywords: ["todo", "action", "assignation"], group: "Pilotage" },
    { id: "forms", label: "Formulaires", description: "Créer et gérer les formulaires", href: `${base}/forms`, keywords: ["sondage", "collecte", "réponse"], group: "Outils" },
    { id: "automations", label: "Automatisations", description: "Créer et suivre les workflows", href: `${base}/automations`, keywords: ["workflow", "règle", "déclencheur"], group: "Outils" },
    { id: "marketplace", label: "Marketplace", description: "Découvrir les créations .pact", href: `${base}/marketplace`, keywords: ["extension", "plugin", "modèle"], group: "Outils" },
    ...(canManageFinance ? [{ id: "sign", label: "PACTORA Sign", description: "Gérer les enveloppes de signature", href: `${base}/sign`, keywords: ["signature", "signer", "paraphe"], group: "Outils" }] : []),
    { id: "pdf", label: "Atelier PDF", description: "Assembler et travailler les PDF", href: `${base}/pdf-tools`, keywords: ["fusion", "pdf", "page"], group: "Outils" },
    ...(canManageFinance ? [{ id: "pact", label: "Format natif .PACT", description: "Créer et gérer les paquets PACTORA", href: `${base}/pact-format`, keywords: ["paquet", "archive", "natif"], group: "Outils" }] : []),
    { id: "notifications", label: "Notifications", description: "Consulter les alertes et événements", href: `${base}/notifications`, keywords: ["alerte", "message"], group: "Espace" },
    ...(canViewAudit ? [{ id: "activity", label: "Journal d’activité", description: "Consulter la chronologie d’audit", href: `${base}/activity`, keywords: ["audit", "historique", "preuve"], group: "Administration" }] : []),
    ...(canManageTeam ? [{ id: "team", label: "Équipe & accès", description: "Gérer les membres et permissions", href: `${base}/team`, keywords: ["membre", "rôle", "permission"], group: "Administration" }] : []),
    ...(canManageTeam ? [{ id: "settings", label: "Paramètres", description: "Configurer l’organisation", href: `${base}/settings`, keywords: ["configuration", "préférence"], group: "Administration" }] : []),
    { id: "create-document", label: "Créer un document", description: "Ouvrir le formulaire de création commerciale", href: `${base}#operations`, keywords: ["nouvelle facture", "devis", "facture", "créer"], group: "Actions rapides" },
    { id: "new-contact", label: "Ajouter un contact", description: "Ouvrir la gestion des contacts", href: `${base}#contacts`, keywords: ["nouveau client", "fournisseur", "ajouter"], group: "Actions rapides" },
  ], [base, canManageFinance, canManageTeam, canViewAudit]);

  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    return commands
      .map((item) => ({
        item,
        score: scoreWorkspaceCommandMatch(item.label, item.description, item.keywords, query),
      }))
      .filter((entry): entry is { item: CommandItem; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item);
  }, [commands, query]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
  }, []);

  const navigate = useCallback((href: string) => {
    close();
    router.push(href);
  }, [close, router]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      } else if (event.key === "Escape" && open) {
        event.preventDefault();
        if (query) setQuery("");
        else close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, open, query]);

  useEffect(() => {
    if (!open) {
      const previous = previousFocusRef.current;
      if (previous?.isConnected) previous.focus();
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : triggerRef.current;
    setActiveIndex(0);
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const keepFocusInside = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = document.getElementById("pactora-command-dialog");
      const focusable = dialog?.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keepFocusInside);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keepFocusInside);
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    activeOptionRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, visibleCommands.length]);

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => visibleCommands.length ? Math.min(index + 1, visibleCommands.length - 1) : 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => visibleCommands.length ? Math.max(index - 1, 0) : 0);
    } else if (event.key === "Enter" && visibleCommands[activeIndex]) {
      event.preventDefault();
      navigate(visibleCommands[activeIndex].href);
    }
  };

  const groups = useMemo(() => {
    const ordered = ["Actions rapides", "Navigation", "Finances", "Pilotage", "Outils", "Espace", "Administration"];
    return ordered.map((group) => ({ group, items: filtered.filter((item) => item.group === group) })).filter((group) => group.items.length);
  }, [filtered]);
  const visibleCommands = useMemo(() => groups.flatMap(({ items }) => items), [groups]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(0, visibleCommands.length - 1)));
  }, [visibleCommands.length]);

  let itemIndex = -1;

  return (
    <>
      <button ref={triggerRef} className="pactora-command-trigger" type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-controls="pactora-command-dialog" aria-keyshortcuts="Control+K Meta+K">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
        <span>Rechercher ou agir…</span><kbd>Ctrl K</kbd>
      </button>
      {open ? (
        <div className="pactora-command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
          <section id="pactora-command-dialog" className="pactora-command-dialog" role="dialog" aria-modal="true" aria-labelledby="pactora-command-title">
            <h2 id="pactora-command-title" className="sr-only">Recherche et actions rapides</h2>
            <div className="pactora-command-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
              <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onInputKeyDown} placeholder="Rechercher un module ou une action…" aria-label="Rechercher une commande" role="combobox" aria-autocomplete="list" aria-expanded="true" aria-haspopup="listbox" aria-controls="pactora-command-results" aria-activedescendant={visibleCommands[activeIndex] ? `pactora-command-option-${visibleCommands[activeIndex].id}` : undefined} />
              <kbd>ESC</kbd>
            </div>
            <p className="sr-only" role="status" aria-live="polite">{filtered.length} résultat{filtered.length > 1 ? "s" : ""}</p>
            <div id="pactora-command-results" className="pactora-command-results" role="listbox" aria-label="Commandes disponibles">
              {groups.map(({ group, items }) => (
                <div className="pactora-command-group" key={group}>
                  <p>{group}</p>
                  {items.map((item) => {
                    itemIndex += 1;
                    const index = itemIndex;
                    return (
                      <button id={`pactora-command-option-${item.id}`} className={index === activeIndex ? "pactora-command-item is-active" : "pactora-command-item"} type="button" role="option" aria-selected={index === activeIndex} ref={index === activeIndex ? activeOptionRef : undefined} key={item.id} onMouseEnter={() => setActiveIndex(index)} onClick={() => navigate(item.href)}>
                        <span className="pactora-command-item-mark" aria-hidden="true">{item.group === "Actions rapides" ? "＋" : "↗"}</span>
                        <span className="pactora-command-item-copy"><strong>{item.label}</strong><small>{item.description}</small></span>
                        {index === activeIndex ? <kbd>↵</kbd> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
              {filtered.length === 0 ? <p className="pactora-command-empty">Aucun résultat. Essayez un autre terme.</p> : null}
            </div>
            <footer className="pactora-command-footer"><span><kbd>↑</kbd> <kbd>↓</kbd> naviguer</span><span><kbd>↵</kbd> ouvrir</span><span><kbd>ESC</kbd> effacer / fermer</span></footer>
          </section>
        </div>
      ) : null}
    </>
  );
}
