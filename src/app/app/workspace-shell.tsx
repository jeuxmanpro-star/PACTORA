import Link from "next/link";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/auth/actions";
import { PactoraMark } from "@/app/pactora-mark";
import { ThemeSwitch } from "./theme-switch";
import { WorkspaceMotionSwitch } from "./motion-switch";
import { NotificationCenter } from "./notification-center";
import { CommandPalette } from "./command-palette";
import { WorkspaceNavigation } from "./workspace-navigation";

type WorkspaceShellProps = {
  children: ReactNode;
  organizationId?: string;
  organizationName?: string;
  active?: "overview" | "calendar" | "feedback" | "files" | "contacts" | "activity" | "team" | "settings" | "budgets" | "expenses" | "cash" | "contracts" | "procurement" | "stamps" | "notifications" | "automations" | "analytics" | "pdf" | "receivables" | "accounting" | "communications" | "crm" | "marketplace" | "pactFormat" | "imageStudio" | "logoStudio" | "backgroundRemoval" | "qrStudio" | "barcodeStudio" | "forms" | "developer" | "chat" | "assistant" | "tasks" | "receipts" | "slipStudio" | "personalFinance" | "signatureStudio" | "sign" | "atelier" | "pdfOcr" | "imageText" | "templateStudio" | "subscription" | "personal";
  canViewAudit?: boolean;
  canManageTeam?: boolean;
  canManageFinance?: boolean;
};

type WorkspaceIconName = "overview" | "calendar" | "feedback" | "personal" | "personalFinance" | "analytics" | "notifications" | "files" | "contacts" | "crm" | "contracts" | "procurement" | "communications" | "chat" | "assistant" | "tasks" | "receipts" | "expenses" | "budgets" | "cash" | "receivables" | "accounting" | "atelier" | "marketplace" | "pdf" | "slipStudio" | "templateStudio" | "pdfOcr" | "sign" | "imageStudio" | "imageText" | "logoStudio" | "backgroundRemoval" | "signatureStudio" | "qrStudio" | "barcodeStudio" | "forms" | "automations" | "stamps" | "pactFormat" | "activity" | "developer" | "team" | "subscription" | "settings";

type WorkspaceNavigationItem = {
  label: string;
  href: string;
  key: string;
  icon: WorkspaceIconName;
};

type WorkspaceNavigationGroup = {
  label: string;
  items: WorkspaceNavigationItem[];
};

const workspaceIconPaths: Record<WorkspaceIconName, ReactNode> = {
  overview: <><path d="m3.5 10 8.5-7 8.5 7v10.5a1 1 0 0 1-1 1h-5.2v-7h-4.6v7H4.5a1 1 0 0 1-1-1V10Z"/></>,
  personal: <><circle cx="12" cy="8" r="3.2"/><path d="M5 20c.5-3.7 2.8-5.5 7-5.5s6.5 1.8 7 5.5M19 4v4M17 6h4"/></>,
  personalFinance: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 14h4M16 14h.01"/></>,
  analytics: <><path d="M4 19.5h16M6 16V9.5M12 16V4.5M18 16v-4.5"/></>,
  calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/></>,
  feedback: <><path d="M4 5.5h16v12H9l-5 3z"/><path d="M8 10h8M8 13.5h5"/></>,
  notifications: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  files: <><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5M8.5 13h7M8.5 16.5h7"/></>,
  contacts: <><circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c.5-3.6 2.7-5.4 6.2-5.4s5.7 1.8 6.2 5.4M16 5.3a3.2 3.2 0 0 1 0 6.2M17.2 14.7c2.3.7 3.6 2.4 4 5.3"/></>,
  crm: <><circle cx="9" cy="8" r="3"/><path d="M3 20c.4-3.3 2.4-5 6-5 2.2 0 3.8.6 4.8 1.8M16 8h5M18.5 5.5v5M16 16h5M16 19h5"/></>,
  contracts: <><path d="M6 3.5h9l4 4v13H6zM15 3.5v4h4M9 12h7M9 15.5h5"/><path d="m9 18 1.4 1.4L14 16"/></>,
  procurement: <><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 1.9-1.5L21 8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></>,
  communications: <><path d="M4 5.5h16v11H9l-5 3zM8 9h8M8 12.5h5"/></>,
  chat: <><path d="M4 4.5h16v12H9l-5 3z"/><path d="M8 9h8M8 12.5h5"/></>,
  assistant: <><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="4.2"/></>,
  tasks: <><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/></>,
  receipts: <><path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4zM9 8h6M9 11.5h6M9 15h4"/></>,
  expenses: <><path d="M4 5.5h16v15H4zM8 3.5v4M16 3.5v4M4 10h16M8 14h3M8 17h6"/></>,
  budgets: <><path d="M4 19.5h16M6 16V9.5M12 16V4.5M18 16v-4.5M4 9.5h4M10 4.5h4M16 11.5h4"/></>,
  cash: <><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 9h.01M17 15h.01"/></>,
  receivables: <><path d="M4 5h16v14H4zM8 9h8M8 12.5h4"/><path d="m14 16 2 2 4-4"/></>,
  accounting: <><path d="M4 4h16v16H4zM8 8h3v3H8zM14 8h3M14 11h3M8 15h9M8 18h9"/></>,
  atelier: <><path d="m4 17 9-9 4 4-9 9H4zM13 8l2-2 4 4-2 2M4 21h16"/></>,
  marketplace: <><path d="M4 9h16l-1.5-5h-13zM5 9v11h14V9M9 20v-6h6v6"/><path d="M4 9a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0"/></>,
  pdf: <><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5"/><path d="M8 13h2a1.5 1.5 0 0 1 0 3H8zM13 16v-3h1a1.5 1.5 0 0 1 0 3z"/></>,
  slipStudio: <><path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4zM9 8h6M9 11h6M9 14h4"/></>,
  templateStudio: <><rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9h17M9 9v11M13 13h4M13 16h4"/></>,
  pdfOcr: <><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5"/><path d="M8 13h8M8 16h5M7 10h.01M17 10h.01"/></>,
  sign: <><path d="M4 18c3-5 4-8 6-8 2 0 0 6 2 6 1.5 0 2-3 3-3 1.5 0 1 4 5 4"/><path d="M4 21h16M16 4l4 4M14.5 5.5l4 4"/></>,
  imageStudio: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-4 3 2 3-3 5 5"/></>,
  imageText: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 12h7M7 15h9"/></>,
  logoStudio: <><path d="M12 3 14.5 9.5 21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/></>,
  backgroundRemoval: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18M15 3v18M3 15h18"/></>,
  signatureStudio: <><path d="M3 17c3-4 4-8 6-8 2 0 0 7 2 7 1.5 0 2-3 3-3 1.5 0 1 4 4 4"/><path d="M3 21h18"/></>,
  qrStudio: <><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM19 14v3M14 19h3M20 20h1"/></>,
  barcodeStudio: <><path d="M4 5v14M7 5v14M10 5v14M13 5v14M16 5v14M19 5v14M21 5v14"/></>,
  forms: <><rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h2M13 12h3M8 16h8"/></>,
  automations: <><path d="M4 7h5l3 5 3-5h5M4 17h5l3-5 3 5h5"/><circle cx="4" cy="7" r="1.5"/><circle cx="20" cy="7" r="1.5"/><circle cx="4" cy="17" r="1.5"/><circle cx="20" cy="17" r="1.5"/></>,
  stamps: <><path d="M8 4.5h8v4l2.5 3.5v2H5.5v-2L8 8.5zM4 17h16v3H4z"/></>,
  pactFormat: <><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5"/><path d="M8 13h8M8 16h8"/></>,
  activity: <><path d="M3 12h4l2.5-7 5 14 2.5-7H21"/></>,
  developer: <><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></>,
  team: <><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 20c.5-3.5 2.7-5.2 6.5-5.2s6 1.7 6.5 5.2M15 15c3.8-.2 5.8 1.5 6.2 5"/></>,
  subscription: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
  settings: <><circle cx="12" cy="12" r="3.2"/><path d="m19.4 13.5 1.1.9-1.5 2.6-1.4-.5a7.8 7.8 0 0 1-1.7 1l-.2 1.5h-3l-.3-1.5a7.8 7.8 0 0 1-1.7-1l-1.4.5-1.5-2.6 1.1-.9a7.5 7.5 0 0 1 0-2l-1.1-.9 1.5-2.6 1.4.5a7.8 7.8 0 0 1 1.7-1l.3-1.5h3l.2 1.5a7.8 7.8 0 0 1 1.7 1l1.4-.5 1.5 2.6-1.1.9a7.5 7.5 0 0 1 0 2Z"/></>,
};

function WorkspaceNavIcon({ name }: { name: WorkspaceIconName }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{workspaceIconPaths[name]}</svg>;
}

export async function WorkspaceShell({ children, organizationId, organizationName, active = "overview", canViewAudit = false, canManageTeam = false, canManageFinance = false }: WorkspaceShellProps) {
  const base = organizationId ? `/app/${organizationId}` : "/app";
  const navigationGroups: WorkspaceNavigationGroup[] = [
    { label: "Espace", items: [
      { label: "Vue d’ensemble", href: base, key: "overview", icon: "overview" as const },
      { label: "Espace personnel", href: "/app/personal", key: "personal", icon: "personal" as const },
      { label: "Finances personnelles", href: "/app/personal-finance", key: "personalFinance", icon: "personalFinance" as const },
      ...(organizationId ? [
        { label: "Analyses", href: `${base}/analytics`, key: "analytics", icon: "analytics" as const },
        { label: "Agenda", href: `${base}/calendar`, key: "calendar", icon: "calendar" as const },
        { label: "Notifications", href: `${base}/notifications`, key: "notifications", icon: "notifications" as const },
      ] : []),
    ] },
    ...(organizationId ? [
      { label: "Activité", items: [
        { label: "Documents & fichiers", href: `${base}/files`, key: "files", icon: "files" as const },
        { label: "Clients & fournisseurs", href: `${base}#contacts`, key: "contacts", icon: "contacts" as const },
        { label: "CRM commercial", href: `${base}/crm`, key: "crm", icon: "crm" as const },
        { label: "Contrats", href: `${base}/contracts`, key: "contracts", icon: "contracts" as const },
        { label: "Achats", href: `${base}/procurement`, key: "procurement", icon: "procurement" as const },
        { label: "Communications", href: `${base}/communications`, key: "communications", icon: "communications" as const },
        { label: "Chat d’équipe", href: `${base}/chat`, key: "chat", icon: "chat" as const },
        { label: "Donner un avis", href: `${base}/feedback`, key: "feedback", icon: "feedback" as const },
        { label: "PACTOR-AI", href: `${base}/assistant`, key: "assistant", icon: "assistant" as const },
        { label: "Tâches", href: `${base}/tasks`, key: "tasks", icon: "tasks" as const },
        { label: "Reçus de paiement", href: `${base}/receipts`, key: "receipts", icon: "receipts" as const },
      ] },
      { label: "Finances", items: [
        { label: "Dépenses", href: `${base}/expenses`, key: "expenses", icon: "expenses" as const },
        { label: "Budgets", href: `${base}/budgets`, key: "budgets", icon: "budgets" as const },
        ...(canManageFinance ? [
          { label: "Trésorerie", href: `${base}/cash`, key: "cash", icon: "cash" as const },
          { label: "Créances & relances", href: `${base}/receivables`, key: "receivables", icon: "receivables" as const },
          { label: "Comptabilité générale", href: `${base}/accounting`, key: "accounting", icon: "accounting" as const },
        ] : []),
      ] },
      { label: "Outils & création", items: [
        { label: "Atelier créatif", href: `${base}/atelier`, key: "atelier", icon: "atelier" as const },
        { label: "Marketplace", href: `${base}/marketplace`, key: "marketplace", icon: "marketplace" as const },
        { label: "Atelier PDF", href: `${base}/pdf-tools`, key: "pdf", icon: "pdf" as const },
        { label: "Studio de reçus & bons", href: `${base}/slip-studio`, key: "slipStudio", icon: "slipStudio" as const },
        { label: "Studio de modèles PDF", href: `${base}/template-studio`, key: "templateStudio", icon: "templateStudio" as const },
        { label: "Lecture OCR", href: `${base}/pdf-tools/ocr`, key: "pdfOcr", icon: "pdfOcr" as const },
        ...(canManageFinance ? [{ label: "Pactora Sign", href: `${base}/sign`, key: "sign", icon: "sign" as const }] : []),
        { label: "Atelier image", href: `${base}/image-studio`, key: "imageStudio", icon: "imageStudio" as const },
        { label: "Lecture de texte sur image", href: `${base}/image-text-reader`, key: "imageText", icon: "imageText" as const },
        { label: "Studio de logos", href: `${base}/logo-studio`, key: "logoStudio", icon: "logoStudio" as const },
        { label: "Suppression d’arrière-plan", href: `${base}/background-removal`, key: "backgroundRemoval", icon: "backgroundRemoval" as const },
        { label: "Studio de signature", href: `${base}/signature-studio`, key: "signatureStudio", icon: "signatureStudio" as const },
                { label: "Studio QR Code", href: `${base}/qr-studio`, key: "qrStudio", icon: "qrStudio" as const },
        { label: "Studio code-barres", href: `${base}/barcode-studio`, key: "barcodeStudio", icon: "barcodeStudio" as const },
        { label: "Formulaires & sondages", href: `${base}/forms`, key: "forms", icon: "forms" as const },
        { label: "Automatisations", href: `${base}/automations`, key: "automations", icon: "automations" as const },
        ...(canManageFinance ? [
          { label: "Atelier de tampons", href: `${base}/stamps`, key: "stamps", icon: "stamps" as const },
          { label: "Format .PACT", href: `${base}/pact-format`, key: "pactFormat", icon: "pactFormat" as const },
        ] : []),
      ] },
      ...(canViewAudit || canManageTeam ? [{ label: "Administration", items: [
        ...(canViewAudit ? [{ label: "Journal d’activité", href: `${base}/activity`, key: "activity", icon: "activity" as const }] : []),
        ...(canManageTeam ? [
          { label: "API développeur", href: `${base}/developer`, key: "developer", icon: "developer" as const },
          { label: "Équipe & accès", href: `${base}/team`, key: "team", icon: "team" as const },
          { label: "Abonnement PACTORA", href: `${base}/subscription`, key: "subscription", icon: "subscription" as const },
          { label: "Paramètres", href: `${base}/settings`, key: "settings", icon: "settings" as const },
        ] : []),
      ] }] : []),
    ] : []),
  ];
  const activeNavigationItem = navigationGroups.flatMap((group) => group.items).find((item) => item.key === active);

  return (
    <div className="workspace-frame">
      <a className="workspace-skip-link" href="#workspace-content">Aller au contenu principal</a>
      <aside className="workspace-sidebar">
        <Link href="/" className="workspace-sidebar-brand"><PactoraMark size={35} /><span>PACTORA</span></Link>
        <div className="workspace-sidebar-label">ESPACE DE TRAVAIL</div>
        <details className="workspace-nav-disclosure" open>
          <summary className="workspace-nav-toggle"><span>Navigation</span><span aria-hidden="true">⌄</span></summary>
          <WorkspaceNavigation
            groups={navigationGroups.map((group) => ({
              ...group,
              items: group.items.map((item) => ({
                ...item,
                icon: <WorkspaceNavIcon name={item.icon} />,
              })),
            }))}
            active={active}
          />
        </details>
        <div className="workspace-sidebar-bottom">
          <div className="workspace-sidebar-context"><span className="workspace-context-dot" /><div><small>{organizationId ? "ORGANISATION ACTIVE" : "ESPACE PERSONNEL"}</small><strong>{organizationName ?? "Mes espaces"}</strong></div></div>
          <Link href="/" className="workspace-sidebar-help">← Site PACTORA</Link>
        </div>
      </aside>
      <div className="workspace-main-column">
        <header className="workspace-globalbar">
          <nav className="workspace-breadcrumb" aria-label="Fil d’Ariane"><Link href="/" className="workspace-breadcrumb-home">PACTORA</Link><span aria-hidden="true">/</span><Link href={base} className="workspace-breadcrumb-context">{organizationName ?? "Mes espaces"}</Link>{activeNavigationItem ? <><span aria-hidden="true">/</span><strong className="workspace-breadcrumb-current" aria-current="page">{activeNavigationItem.label}</strong></> : null}</nav>
          <div className="workspace-global-actions">
            {organizationId ? <CommandPalette organizationId={organizationId} canManageFinance={canManageFinance} canManageTeam={canManageTeam} canViewAudit={canViewAudit}/> : null}
            {organizationId ? (
              <Suspense fallback={<span className="notification-center-placeholder" role="status">Chargement des notifications…</span>}>
                <NotificationCenter organizationId={organizationId} />
              </Suspense>
            ) : null}
            <ThemeSwitch />
            <WorkspaceMotionSwitch />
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
