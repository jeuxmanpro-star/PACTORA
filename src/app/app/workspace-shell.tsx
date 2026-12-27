import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/auth/actions";
import { PactoraMark } from "@/app/pactora-mark";
import { ThemeSwitch } from "./theme-switch";
import { NotificationCenter } from "./notification-center";
import { CommandPalette } from "./command-palette";

type WorkspaceShellProps = {
  children: ReactNode;
  organizationId?: string;
  organizationName?: string;
  active?: "overview" | "files" | "contacts" | "activity" | "team" | "settings" | "budgets" | "expenses" | "cash" | "contracts" | "procurement" | "stamps" | "notifications" | "automations" | "analytics" | "pdf" | "receivables" | "accounting" | "communications" | "crm" | "marketplace" | "pactFormat" | "imageStudio" | "logoStudio" | "backgroundRemoval" | "qrStudio" | "barcodeStudio" | "forms" | "developer" | "chat" | "tasks" | "receipts" | "slipStudio" | "personalFinance" | "signatureStudio" | "sign" | "atelier" | "pdfOcr" | "imageText" | "templateStudio" | "subscription" | "personal";
  canViewAudit?: boolean;
  canManageTeam?: boolean;
  canManageFinance?: boolean;
};

function WorkspaceNavIcon({ name }: { name: "overview" | "files" | "contacts" | "activity" | "settings" | "budgets" | "expenses" | "cash" | "stamps" | "notifications" }) {
  if (name === "overview") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 10 8.5-7 8.5 7v10.5a1 1 0 0 1-1 1h-5.2v-7h-4.6v7H4.5a1 1 0 0 1-1-1V10Z" /></svg>;
  if (name === "files") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h9l5 5v12H5z" /><path d="M14 3.5v5h5M8.5 13h7M8.5 16.5h7" /></svg>;
  if (name === "contacts") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.8 20c.5-3.6 2.7-5.4 6.2-5.4s5.7 1.8 6.2 5.4M16 5.3a3.2 3.2 0 0 1 0 6.2M17.2 14.7c2.3.7 3.6 2.4 4 5.3" /></svg>;
  if (name === "cash") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M7 9h.01M17 15h.01" /></svg>;
  if (name === "expenses") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v15H4zM8 3.5v4M16 3.5v4M4 10h16M8 14h3M8 17h6" /></svg>;
  if (name === "stamps") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5h8v4l2.5 3.5v2H5.5v-2L8 8.5zM4 17h16v3H4zM12 4.5v-2" /></svg>;
  if (name === "budgets") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5h16M6 16V9.5M12 16V4.5M18 16v-4.5" /><path d="M4 9.5h4M10 4.5h4M16 11.5h4" /></svg>;
  if (name === "notifications") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>;
  if (name === "settings") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" /><path d="m19.4 13.5 1.1.9-1.5 2.6-1.4-.5a7.8 7.8 0 0 1-1.7 1l-.2 1.5h-3l-.3-1.5a7.8 7.8 0 0 1-1.7-1l-1.4.5-1.5-2.6 1.1-.9a7.5 7.5 0 0 1 0-2l-1.1-.9 1.5-2.6 1.4.5a7.8 7.8 0 0 1 1.7-1l.3-1.5h3l.2 1.5a7.8 7.8 0 0 1 1.7 1l1.4-.5 1.5 2.6-1.1.9a7.5 7.5 0 0 1 0 2Z" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" /><path d="M3.5 3.8v4.7h4.7M12 7v5l3.2 2" /></svg>;
}

export async function WorkspaceShell({ children, organizationId, organizationName, active = "overview", canViewAudit = false, canManageTeam = false, canManageFinance = false }: WorkspaceShellProps) {
  const base = organizationId ? `/app/${organizationId}` : "/app";
  const navigationGroups = [
    { label: "Espace", items: [
      { label: "Vue d’ensemble", href: base, key: "overview", icon: "overview" as const },
      { label: "Espace personnel", href: "/app/personal", key: "personal", icon: "files" as const },
      { label: "Finances personnelles", href: "/app/personal-finance", key: "personalFinance", icon: "cash" as const },
      { label: "Analyses", href: `${base}/analytics`, key: "analytics", icon: "activity" as const },
      { label: "Notifications", href: `${base}/notifications`, key: "notifications", icon: "notifications" as const },
    ] },
    ...(organizationId ? [
      { label: "Activité", items: [
        { label: "Documents & fichiers", href: `${base}/files`, key: "files", icon: "files" as const },
        { label: "Clients & fournisseurs", href: `${base}#contacts`, key: "contacts", icon: "contacts" as const },
        { label: "CRM commercial", href: `${base}/crm`, key: "crm", icon: "contacts" as const },
        { label: "Contrats", href: `${base}/contracts`, key: "contracts", icon: "files" as const },
        { label: "Achats", href: `${base}/procurement`, key: "procurement", icon: "files" as const },
        { label: "Communications", href: `${base}/communications`, key: "communications", icon: "notifications" as const },
        { label: "Chat d’équipe", href: `${base}/chat`, key: "chat", icon: "notifications" as const },
        { label: "Tâches", href: `${base}/tasks`, key: "tasks", icon: "files" as const },
        { label: "Reçus de paiement", href: `${base}/receipts`, key: "receipts", icon: "files" as const },
      ] },
      { label: "Finances", items: [
        { label: "Dépenses", href: `${base}/expenses`, key: "expenses", icon: "expenses" as const },
        { label: "Budgets", href: `${base}/budgets`, key: "budgets", icon: "budgets" as const },
        ...(canManageFinance ? [
          { label: "Trésorerie", href: `${base}/cash`, key: "cash", icon: "cash" as const },
          { label: "Créances & relances", href: `${base}/receivables`, key: "receivables", icon: "cash" as const },
          { label: "Comptabilité générale", href: `${base}/accounting`, key: "accounting", icon: "cash" as const },
        ] : []),
      ] },
      { label: "Outils & création", items: [
        { label: "Atelier créatif", href: `${base}/atelier`, key: "atelier", icon: "files" as const },
        { label: "Marketplace", href: `${base}/marketplace`, key: "marketplace", icon: "files" as const },
        { label: "Atelier PDF", href: `${base}/pdf-tools`, key: "pdf", icon: "files" as const },
        { label: "Studio de reçus & bons", href: `${base}/slip-studio`, key: "slipStudio", icon: "stamps" as const },
        { label: "Studio de modèles PDF", href: `${base}/template-studio`, key: "templateStudio", icon: "files" as const },
        { label: "Lecture OCR", href: `${base}/pdf-tools/ocr`, key: "pdfOcr", icon: "files" as const },
        ...(canManageFinance ? [{ label: "Pactora Sign", href: `${base}/sign`, key: "sign", icon: "files" as const }] : []),
        { label: "Atelier image", href: `${base}/image-studio`, key: "imageStudio", icon: "files" as const },
        { label: "Lecture de texte sur image", href: `${base}/image-text-reader`, key: "imageText", icon: "files" as const },
        { label: "Studio de logos", href: `${base}/logo-studio`, key: "logoStudio", icon: "files" as const },
        { label: "Suppression d’arrière-plan", href: `${base}/background-removal`, key: "backgroundRemoval", icon: "files" as const },
        { label: "Studio de signature", href: `${base}/signature-studio`, key: "signatureStudio", icon: "files" as const },
                { label: "Studio QR Code", href: `${base}/qr-studio`, key: "qrStudio", icon: "files" as const },
        { label: "Studio code-barres", href: `${base}/barcode-studio`, key: "barcodeStudio", icon: "files" as const },
        { label: "Formulaires & sondages", href: `${base}/forms`, key: "forms", icon: "files" as const },
        { label: "Automatisations", href: `${base}/automations`, key: "automations", icon: "activity" as const },
        ...(canManageFinance ? [
          { label: "Atelier de tampons", href: `${base}/stamps`, key: "stamps", icon: "stamps" as const },
          { label: "Format .PACT", href: `${base}/pact-format`, key: "pactFormat", icon: "files" as const },
        ] : []),
      ] },
      ...(canViewAudit || canManageTeam ? [{ label: "Administration", items: [
        ...(canViewAudit ? [{ label: "Journal d’activité", href: `${base}/activity`, key: "activity", icon: "activity" as const }] : []),
        ...(canManageTeam ? [
          { label: "API développeur", href: `${base}/developer`, key: "developer", icon: "activity" as const },
          { label: "Équipe & accès", href: `${base}/team`, key: "team", icon: "contacts" as const },
          { label: "Abonnement PACTORA", href: `${base}/subscription`, key: "subscription", icon: "settings" as const },
          { label: "Paramètres", href: `${base}/settings`, key: "settings", icon: "settings" as const },
        ] : []),
      ] }] : []),
    ] : []),
  ];

  return (
    <div className="workspace-frame">
      <a className="workspace-skip-link" href="#workspace-content">Aller au contenu principal</a>
      <aside className="workspace-sidebar">
        <Link href="/" className="workspace-sidebar-brand"><PactoraMark size={35} /><span>PACTORA</span></Link>
        <div className="workspace-sidebar-label">ESPACE DE TRAVAIL</div>
        <details className="workspace-nav-disclosure" open>
          <summary className="workspace-nav-toggle"><span>Navigation</span><span aria-hidden="true">⌄</span></summary>
          <nav className="workspace-navigation" aria-label="Navigation principale">
            {navigationGroups.map((group) => (
              <details className="workspace-nav-group" key={group.label} open={group.items.some((item) => active === item.key)}>
                <summary className="workspace-nav-group-toggle">{group.label}<span aria-hidden="true">⌄</span></summary>
                {group.items.map((item) => (
                  <Link key={item.key} href={item.href} className={active === item.key ? "workspace-nav-link is-active" : "workspace-nav-link"} aria-current={active === item.key ? "page" : undefined}>
                    <span className="workspace-nav-icon"><WorkspaceNavIcon name={item.icon} /></span>{item.label}
                  </Link>
                ))}
              </details>
            ))}
          </nav>
        </details>
        <div className="workspace-sidebar-bottom">
          <div className="workspace-sidebar-context"><span className="workspace-context-dot" /><div><small>ORGANISATION ACTIVE</small><strong>{organizationName ?? "Mes espaces"}</strong></div></div>
          <Link href="/" className="workspace-sidebar-help">← Site PACTORA</Link>
        </div>
      </aside>
      <div className="workspace-main-column">
        <header className="workspace-globalbar">
          <div className="workspace-breadcrumb"><span>PACTORA</span><span>/</span><strong>{organizationName ?? "Mes espaces"}</strong></div>
          <div className="workspace-global-actions">
            {organizationId ? <CommandPalette organizationId={organizationId} canManageFinance={canManageFinance} canManageTeam={canManageTeam} canViewAudit={canViewAudit}/> : null}
            {organizationId ? <NotificationCenter organizationId={organizationId}/> : null}
            <ThemeSwitch />
            <span className="workspace-secure-label"><i /> Espace sécurisé</span>
            <form action={signOutAction}><button className="workspace-signout" type="submit">Déconnexion <span aria-hidden="true">↗</span></button></form>
          </div>
        </header>
        <div id="workspace-content" className="workspace-content-anchor" tabIndex={-1}>
          {children}
        </div>
      </div>
    </div>
  );
}
