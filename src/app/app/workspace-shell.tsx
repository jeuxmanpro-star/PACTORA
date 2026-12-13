import Link from "next/link";
import type { ReactNode } from "react";
import { signOutAction } from "@/app/auth/actions";
import { PactoraMark } from "@/app/pactora-mark";
import { ThemeSwitch } from "./theme-switch";

type WorkspaceShellProps = {
  children: ReactNode;
  organizationId?: string;
  organizationName?: string;
  active?: "overview" | "files" | "contacts";
};

export function WorkspaceShell({ children, organizationId, organizationName, active = "overview" }: WorkspaceShellProps) {
  const base = organizationId ? `/app/${organizationId}` : "/app";
  const navigation = [
    { label: "Vue d’ensemble", href: base, key: "overview", icon: "⌂" },
    ...(organizationId ? [
      { label: "Coffre documentaire", href: `${base}/files`, key: "files", icon: "▤" },
      { label: "Clients & fournisseurs", href: `${base}#contacts`, key: "contacts", icon: "◉" },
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
              <span aria-hidden="true">{item.icon}</span>{item.label}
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
