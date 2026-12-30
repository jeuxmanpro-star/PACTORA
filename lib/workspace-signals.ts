import type { WorkspacePulse } from "./workspace-pulse";

export type WorkspaceSignal = {
  id: string;
  tone: "attention" | "opportunity" | "positive";
  priority: 1 | 2 | 3;
  title: string;
  detail: string;
  action: string;
  href: string;
};

export type SignalContractObligation = {
  id: string;
  contract_id: string;
  title: string;
  status: string;
  due_date: string | null;
  obligation_type: string;
};

export type SignalContract = {
  id: string;
  contract_number: string;
  status: string;
};

export type WorkspaceSignalContext = {
  today: string;
  obligations: readonly SignalContractObligation[];
  contracts: readonly SignalContract[];
};

const DAY_MS = 86_400_000;
const OPEN_OBLIGATION_STATUSES = new Set(["open", "in_progress"]);
const OBLIGATION_TYPE_LABELS: Record<string, string> = {
  deliverable: "livrable",
  payment: "paiement",
  milestone: "jalon",
  compliance: "conformité",
  renewal: "renouvellement",
  other: "engagement",
};

function parseCalendarDate(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? null
    : parsed;
}

/**
 * PACTORA Signal turns verified workspace indicators into a short, explainable
 * action list. It is deterministic: no model, external API, or invented data.
 */
export function buildWorkspaceSignals(
  pulse: WorkspacePulse,
  organizationId: string,
  contractContext?: WorkspaceSignalContext,
): WorkspaceSignal[] {
  const base = `/app/${organizationId}`;
  const signals: WorkspaceSignal[] = [];

  if (contractContext) {
    const today = parseCalendarDate(contractContext.today);
    if (today) {
      const activeContracts = new Map(
        contractContext.contracts
          .filter((contract) => contract.status === "active")
          .map((contract) => [contract.id, contract.contract_number]),
      );

      const contractSignals = contractContext.obligations.flatMap((obligation) => {
        const contractNumber = activeContracts.get(obligation.contract_id);
        const dueDate = parseCalendarDate(obligation.due_date);
        if (
          !contractNumber ||
          !dueDate ||
          !OPEN_OBLIGATION_STATUSES.has(obligation.status)
        ) return [];

        const daysUntilDue = Math.round((dueDate.getTime() - today.getTime()) / DAY_MS);
        if (daysUntilDue > 30) return [];

        const overdue = daysUntilDue < 0;
        return [{
          id: `contract-obligation-${obligation.id}`,
          tone: overdue ? "attention" as const : "opportunity" as const,
          priority: overdue ? 1 as const : daysUntilDue <= 7 ? 2 as const : 3 as const,
          title: overdue
            ? "Un engagement contractuel est en retard"
            : "Un engagement contractuel approche",
          detail: `${obligation.title} · Contrat ${contractNumber} · ${OBLIGATION_TYPE_LABELS[obligation.obligation_type] ?? "engagement"} · échéance ${obligation.due_date}`,
          action: "Ouvrir le contrat",
          href: `${base}/contracts/${obligation.contract_id}`,
          dueDate: obligation.due_date ?? "",
        }];
      });

      contractSignals
        .sort((a, b) => a.priority - b.priority || a.dueDate.localeCompare(b.dueDate))
        .forEach(({ dueDate: _dueDate, ...signal }) => signals.push(signal));
    }
  }

  if (pulse.score === null) {
    signals.push({
      id: "cash-setup",
      tone: "opportunity",
      priority: 2,
      title: "Reliez votre trésorerie",
      detail: "Aucun compte actif dans la devise de référence : le score reste volontairement indisponible.",
      action: "Configurer les comptes",
      href: `${base}/cash`,
    });
  }

  if (pulse.cash < 0n) {
    signals.push({
      id: "negative-cash",
      tone: "attention",
      priority: 1,
      title: "Solde de trésorerie négatif",
      detail: "Le solde agrégé connu est négatif. Vérifiez les écritures et les comptes concernés avant toute décision.",
      action: "Examiner la trésorerie",
      href: `${base}/cash`,
    });
  }

  if (pulse.overdue > 0n) {
    signals.push({
      id: "overdue-receivables",
      tone: "attention",
      priority: 1,
      title: "Des créances sont en retard",
      detail: "Des factures échues présentent encore un montant net à recevoir après paiements, avoirs et remboursements enregistrés.",
      action: "Ouvrir les créances",
      href: `${base}/receivables`,
    });
  } else if (pulse.receivables > 0n) {
    signals.push({
      id: "open-receivables",
      tone: "opportunity",
      priority: 2,
      title: "Des encaissements restent à suivre",
      detail: "Des créances sont ouvertes, mais aucune échéance en retard n'est identifiée dans les données chargées.",
      action: "Suivre les créances",
      href: `${base}/receivables`,
    });
  }

  if (pulse.opportunityCount === 0) {
    signals.push({
      id: "pipeline-empty",
      tone: "opportunity",
      priority: 3,
      title: "Rendez votre pipeline visible",
      detail: "Aucune opportunité active dans la devise de référence n'est disponible pour le calcul.",
      action: "Ouvrir le CRM",
      href: `${base}/crm`,
    });
  }

  if (signals.length === 0 && pulse.score !== null) {
    signals.push({
      id: "steady-operations",
      tone: "positive",
      priority: 3,
      title: "Aucun signal prioritaire détecté",
      detail: "Les indicateurs chargés ne montrent ni solde négatif ni créance échue. Continuez à actualiser vos données.",
      action: "Voir les analyses",
      href: `${base}/analytics`,
    });
  }

  return signals.sort((a, b) => a.priority - b.priority).slice(0, 3);
}
