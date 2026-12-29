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
    const activeContracts = new Map(
      contractContext.contracts
        .filter((contract) => contract.status === "active")
        .map((contract) => [contract.id, contract.contract_number]),
    );
    const obligations = contractContext.obligations.flatMap((obligation) => {
      const contractNumber = activeContracts.get(obligation.contract_id);
      if (
        !contractNumber ||
        !obligation.due_date ||
        !/^\\d{4}-\\d{2}-\\d{2}$/.test(obligation.due_date) ||
        !["open", "in_progress"].includes(obligation.status)
      ) return [];
      const parsedDate = new Date(`${obligation.due_date}T00:00:00.000Z`);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== obligation.due_date) return [];
      return [{ obligation, contractNumber }];
    }).sort((a, b) => (a.obligation.due_date ?? "").localeCompare(b.obligation.due_date ?? ""));

    const next = obligations[0];
    if (next) {
      const today = new Date(`${contractContext.today}T00:00:00.000Z`);
      const dueDate = new Date(`${next.obligation.due_date}T00:00:00.000Z`);
      const daysUntilDue = Math.floor((dueDate.getTime() - today.getTime()) / 86_400_000);
      if (daysUntilDue <= 30) {
        const overdue = daysUntilDue < 0;
        const typeLabels: Record<string, string> = {
          deliverable: "livrable",
          payment: "paiement",
          milestone: "jalon",
          compliance: "conformité",
          renewal: "renouvellement",
          other: "engagement",
        };
        signals.push({
          id: `contract-obligation-${next.obligation.id}`,
          tone: overdue ? "attention" : "opportunity",
          priority: overdue ? 1 : daysUntilDue <= 7 ? 2 : 3,
          title: overdue ? "Un engagement contractuel est en retard" : "Un engagement contractuel approche",
          detail: `${next.obligation.title} · Contrat ${next.contractNumber} · ${typeLabels[next.obligation.obligation_type] ?? "engagement"} · échéance ${next.obligation.due_date}`,
          action: "Ouvrir le contrat",
          href: `${base}/contracts/${next.obligation.contract_id}`,
        });
      }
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
