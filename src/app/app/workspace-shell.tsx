import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/auth/actions";
import { PactoraMark } from "@/app/pactora-mark";
import { ThemeSwitch } from "./theme-switch";

type WorkspaceShellProps = {
  children: ReactNode;
  organizationId?: string;
  organizationName?: string;
  active?: "overview" | "files" | "contacts" | "activity" | "team";
  canViewAudit?: boolean;
  canManageTeam?: boolean;
};

function WorkspaceNavIcon({ name }: { name: "overview" | "files" | "contacts" | "activity" }) {
  if (name === "overview") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 10 8.5-7 8.5 7v10.5a1 1 0 0 1-1 1h-5.2v-7h-4.6v7H4.5a1 1 0 0 1-1-1V10Z" /></svg>;
  if (name === "files") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h9l5 5v12H5z" /><path d="M14 3.5v5h5M8.5 13h7M8.5 16.5h7" /></svg>;
  if (name === "contacts") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5" /><path d="M2.8 20c.5-3.6 2.7-5.4 6.2-5.4s5.7 1.8 6.2 5.4M16 5.3a3.2 3.2 0 0 1 0 6.2M17.2 14.7c2.3.7 3.6 2.4 4 5.3" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" /><path d="M3.5 3.8v4.7h4.7M12 7v5l3.2 2" /></svg>;
}

export function WorkspaceShell({ children, organizationId, organizationName, active = "overview", canViewAudit = false, canManageTeam = false }: WorkspaceShellProps) {
  const base = organizationId ? `/app/${organizationId}` : "/app";
  const navigation = [
    { label: "Vue d’ensemble", href: base, key: "overview", icon: "overview" as const },
    ...(organizationId ? [
      { label: "Coffre documentaire", href: `${base}/files`, key: "files", icon: "files" as const },
      { label: "Clients & fournisseurs", href: `${base}#contacts`, key: "contacts", icon: "contacts" as const },
      ...(canViewAudit ? [{ label: "Journal d’activité", href: `${base}/activity`, key: "activity", icon: "activity" as const }] : []),
      ...(canManageTeam ? [{ label: "Équipe & accès", href: `${base}/team`, key: "team", icon: "contacts" as const }] : []),
    ] : []),
  ];

  return (
    <div className="workspace-frame">
      <aside className="workspace-sidebar">
        <Link href="/" className="workspace-sidebar-brand"><PactoraMark size={35} /><span>PACTORA</span></Link>
        <div className="workspace-sidebar-label">ESPACE DE TRAVAIL</div>
        <nav className="workspace-navigation" aria-label="Navigation principale">
          {navigation.map((item) => (
            <Link key={item.key} href={item.href} className={active === item.key ? "workspace-nav-link is-active" : "workspace-nav-link"} aria-current={active === item.key ? "page" : undefined}>
              <span className="workspace-nav-icon"><WorkspaceNavIcon name={item.icon} /></span>{item.label}
            </Link>
          ))}
        </nav>
        <div className="workspace-sidebar-bottom">
          <div className="workspace-sidebar-context"><span className="workspace-context-dot" /><div><small>ORGANISATION ACTIVE</small><strong>{organizationName ?? "Mes espaces"}</strong></div></div>
          <Link href="/" className="workspace-sidebar-help">← Site PACTORA</Link>
        </div>
      </aside>
      <div className="workspace-main-column">
        <header className="workspace-globalbar">
          <div className="workspace-breadcrumb"><span>PACTORA</span><span>/</span><strong>{organizationName ?? "Mes espaces"}</strong></div>
          <div className="workspace-global-actions">
            <ThemeSwitch />
            <span className="workspace-secure-label"><i /> Espace sécurisé</span>
            <form action={signOutAction}><button className="workspace-signout" type="submit">Déconnexion <span aria-hidden="true">↗</span></button></form>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}
