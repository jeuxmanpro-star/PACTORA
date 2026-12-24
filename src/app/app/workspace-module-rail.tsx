"use client";

import Link from "next/link";
import styles from "./workspace-module-rail.module.css";

type ModuleKey = "overview" | "tasks" | "receipts" | "treasury" | "billing" | "contracts" | "documents" | "operations";

const modules: { key: ModuleKey; label: string; detail: string; path: string; mark: string }[] = [
  { key: "overview", label: "Dashboard", detail: "Vue globale", path: "", mark: "◫" },
  { key: "tasks", label: "Tâches", detail: "Suivi opérationnel", path: "/tasks", mark: "☷" },
  { key: "receipts", label: "Reçus", detail: "Encaissements justifiés", path: "/receipts", mark: "▤" },
  { key: "treasury", label: "Trésorerie", detail: "Comptes & flux", path: "/cash", mark: "↗" },
  { key: "billing", label: "Facturation", detail: "Factures & relances", path: "/receivables", mark: "▤" },
  { key: "contracts", label: "Contrats", detail: "Engagements & délais", path: "/contracts", mark: "⌑" },
  { key: "documents", label: "Documents", detail: "Coffre & versions", path: "/files", mark: "▧" },
  { key: "operations", label: "Opérations", detail: "Journal & contrôle", path: "/activity", mark: "◎" },
];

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
        <span className={styles.caption}>Vos modules de travail</span>
      </div>
      <div className={styles.items}>
        {visibleModules.map((item) => (
          <Link
            key={item.key}
            href={`/app/${organizationId}${item.path}`}
            className={item.key === active ? styles.active : styles.item}
            aria-current={item.key === active ? "page" : undefined}
          >
            <span className={styles.mark} aria-hidden="true">{item.mark}</span>
            <span className={styles.copy}>
              <strong>{item.label}</strong>
              <small>{item.detail}</small>
            </span>
            <span className={styles.arrow} aria-hidden="true">↗</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
