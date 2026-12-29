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

/**
 * PACTORA Signal turns verified workspace indicators into a short, explainable
 * action list. It is deterministic: no model, external API, or invented data.
 */
export function buildWorkspaceSignals(
  pulse: WorkspacePulse,
  organizationId: string,
): WorkspaceSignal[] {
  const base = `/app/${organizationId}`;
  const signals: WorkspaceSignal[] = [];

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
