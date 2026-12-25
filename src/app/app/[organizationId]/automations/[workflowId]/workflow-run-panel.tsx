"use client";

import { useCallback, useEffect, useState } from "react";

type Run = {
  id: string;
  status: "pending" | "running" | "succeeded" | "failed";
  trigger_type: string;
  step_logs: Array<{ nodeId: string; label: string; status: string; detail?: string; at: string }>;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

const triggerLabels: Record<string, string> = { manual: "Manuel", event: "Événement", schedule: "Planification", webhook: "Webhook entrant" };
const statusLabels: Record<Run["status"], string> = {
  pending: "En attente", running: "En cours", succeeded: "Terminée", failed: "Échec",
};

export function WorkflowRunPanel({ organizationId, workflowId, canRun }: { organizationId: string; workflowId: string; canRun: boolean }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isEnabled, setIsEnabled] = useState(false);
  const [savingEnabled, setSavingEnabled] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/organizations/" + organizationId + "/workflows/" + workflowId + "/runs", { cache: "no-store" })
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Historique indisponible.");
    setRuns(data.runs ?? []);
    setIsEnabled(data.isEnabled === true);
  }, [organizationId, workflowId]);

  useEffect(() => {
    let active = true;
    fetch("/api/organizations/" + organizationId + "/workflows/" + workflowId + "/runs", { cache: "no-store" })
      .then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Historique indisponible."); if (active) { setRuns(data.runs ?? []); setIsEnabled(data.isEnabled === true); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Historique indisponible."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, workflowId]);

  useEffect(() => {
    if (!runs.some((run) => run.status === "pending" || run.status === "running")) return;
    const timer = window.setInterval(() => { void refresh().catch(() => undefined); }, 3000);
    return () => window.clearInterval(timer);
  }, [runs, refresh]);

  async function toggleEnabled() {
    if (savingEnabled) return;
    setSavingEnabled(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/workflows/" + workflowId + "/runs", {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: !isEnabled }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Modification impossible.");
      setIsEnabled(data.isEnabled === true);
      setNotice(data.isEnabled ? "Scénario activé : les événements compatibles et les planifications le déclencheront." : "Scénario désactivé.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Modification impossible.");
    } finally { setSavingEnabled(false); }
  }

  async function launch() {
    if (launching) return;
    setLaunching(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/workflows/" + workflowId + "/runs", { method: "POST" })
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Lancement impossible.");
      setNotice("Exécution lancée. Le suivi apparaîtra ci-dessous.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lancement impossible.");
    } finally {
      setLaunching(false);
    }
  }

  return <section className="workspace-section space-y-4">
    <div className="workspace-section-heading"><div><p className="eyebrow">MOTEUR D’EXÉCUTION</p><h2>Tester le scénario</h2><p className="mt-1 text-xs text-[var(--muted)]">Lancez une exécution réelle et consultez chaque étape.</p></div>
      {canRun ? <div className="flex flex-wrap gap-2">
        <button type="button" className="quiet-button" disabled={savingEnabled} onClick={toggleEnabled}>{savingEnabled ? "Enregistrement…" : isEnabled ? "Désactiver les événements" : "Activer les événements"}</button>
        <button type="button" className="button-primary" disabled={launching} onClick={launch}>{launching ? "Lancement…" : "▶ Lancer maintenant"}</button>
      </div> : null}
    </div>
    <p className="text-xs text-[var(--muted)]">{isEnabled ? "Scénario actif : les déclencheurs événementiels et planifiés pris en charge sont actifs." : "Scénario inactif : aucun événement ni aucune planification ne lancera automatiquement ce scénario."}</p>
    {notice ? <p className="text-sm text-[var(--muted)]" role="status">{notice}</p> : null}
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    {loading ? <p className="text-sm text-[var(--muted)]">Chargement de l’historique…</p> : runs.length ? <div className="space-y-3">
      {runs.map((run) => <article key={run.id} className="file-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm">{statusLabels[run.status]}</strong><p className="text-xs text-[var(--muted)]">{triggerLabels[run.trigger_type] ?? run.trigger_type} · {new Date(run.created_at).toLocaleString("fr-FR")}</p></div><span className="rounded-full border border-[var(--line)] px-3 py-1 text-xs">{run.step_logs?.length ?? 0} étape(s)</span></div>
        {run.error_message ? <p className="text-sm text-[var(--danger)]">{run.error_message}</p> : null}
        {run.step_logs?.length ? <ol className="space-y-2 border-l border-[var(--line)] pl-4">{run.step_logs.map((step, index) => <li key={step.nodeId + index} className="text-sm"><div className="flex flex-wrap items-center gap-2"><strong>{step.label}</strong><span className="text-xs text-[var(--muted)]">{step.status === "succeeded" ? "Terminé" : step.status === "started" ? "En cours" : step.status}</span></div>{step.detail ? <p className="text-xs text-[var(--muted)]">{step.detail}</p> : null}</li>)}</ol> : null}
      </article>)}
      <button type="button" className="quiet-button" onClick={() => { void refresh().catch((cause) => setError(cause instanceof Error ? cause.message : "Actualisation impossible.")); }}>Actualiser l’historique ↻</button>
    </div> : <div className="workspace-empty"><h3>Aucune exécution enregistrée.</h3><p>Ajoutez un déclencheur manuel, une action de notification ou une condition, puis lancez votre premier test.</p></div>}
    <p className="text-xs text-[var(--muted)]">Le moteur prend en charge les lancements manuels, les événements métier, les planifications quotidiennes/hebdomadaires/mensuelles, les notifications internes, la création de tâches et de documents, ainsi que les délais durables et les webhooks entrants signés.</p>
  </section>;
}
