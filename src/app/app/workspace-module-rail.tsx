"use client";

import Link from "next/link";
import styles from "./workspace-module-rail.module.css";

type ModuleKey = "overview" | "continuity" | "tasks" | "receipts" | "treasury" | "billing" | "contracts" | "documents" | "operations";

const modules: { key: ModuleKey; label: string; detail: string; path: string }[] = [
  { key: "overview", label: "Dashboard", detail: "Vue globale", path: "" },
  { key: "continuity", label: "Continuity", detail: "Chronologie des engagements", path: "/continuity" },
  { key: "tasks", label: "Tâches", detail: "Suivi opérationnel", path: "/tasks" },
  { key: "receipts", label: "Reçus", detail: "Encaissements justifiés", path: "/receipts" },
  { key: "treasury", label: "Trésorerie", detail: "Comptes & flux", path: "/cash" },
  { key: "billing", label: "Facturation", detail: "Factures & relances", path: "/receivables" },
  { key: "contracts", label: "Contrats", detail: "Engagements & délais", path: "/contracts" },
  { key: "documents", label: "Documents", detail: "Coffre & versions", path: "/files" },
  { key: "operations", label: "Opérations", detail: "Journal & contrôle", path: "/activity" },
];

function ModuleIcon({ name }: { name: ModuleKey }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const drawings: Record<ModuleKey, React.ReactNode> = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/></>,
    continuity: <><path d="M4 5h16M4 12h16M4 19h16"/><circle cx="7" cy="5" r="1.5" fill="currentColor"/><circle cx="17" cy="12" r="1.5" fill="currentColor"/><circle cx="9" cy="19" r="1.5" fill="currentColor"/></>,
    tasks: <><path d="m4 6 1.5 1.5L8 5"/><path d="M11 6h9M4 12l1.5 1.5L8 11"/><path d="M11 12h9M4 18l1.5 1.5L8 17"/><path d="M11 18h9"/></>,
    receipts: <><path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 8h6M9 11.5h6M9 15h4"/></>,
    treasury: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 14h3M16 14h.01"/></>,
    billing: <><path d="M6 3.5h9l4 4v13H6zM15 3.5v4h4"/><path d="M9 12h7M9 15.5h5"/></>,
    contracts: <><path d="M6 3.5h9l4 4v13H6zM15 3.5v4h4"/><path d="M9 12h7M9 15.5h4"/><path d="m9 18 1.4 1.4L14 16"/></>,
    documents: <><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5"/><path d="M8.5 13h7M8.5 16.5h7"/></>,
    operations: <><path d="M3 12h4l2.5-7 5 14 2.5-7H21"/></>,
  };

  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...common}>{drawings[name]}</svg>;
}

export function WorkspaceModuleRail({
  organizationId,
  active,
  showOperations = false,
}: {
  organizationId: string;
  active: ModuleKey;
  showOperations?: boolean;
}) {
  const visibleModules = modules.filter((item) => item.key !== "operations" || showOperations);

  return (
    <nav className={styles.rail} aria-label="Navigation des pôles PACTORA">
      <div className={styles.heading}>
        <span className={styles.eyebrow}>PILOTAGE PACTORA</span>
        <span className={styles.caption}>Accès direct à vos modules</span>
      </div>
      <div className={styles.items}>
        {visibleModules.map((item) => (
          <Link
            key={item.key}
            href={`/app/${organizationId}${item.path}`}
            className={item.key === active ? styles.active : styles.item}
            aria-current={item.key === active ? "page" : undefined}
          >
            <span className={styles.mark}><ModuleIcon name={item.key} /></span>
            <span className={styles.copy}>
              <strong>{item.label}</strong>
              <small>{item.detail}</small>
            </span>
            <svg className={styles.arrow} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M4 12 12 4M5 4h7v7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        ))}
      </div>
    </nav>
  );
}
