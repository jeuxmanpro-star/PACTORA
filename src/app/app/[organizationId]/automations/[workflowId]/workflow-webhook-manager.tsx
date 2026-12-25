"use client";

import { useCallback, useEffect, useState } from "react";

type Trigger = { id: string; label: string };
type Webhook = { id: string; trigger_node_id: string; url: string; active: boolean; created_at: string; last_used_at: string | null };
type Delivery = { id: string; endpoint_id: string; status: "received" | "accepted" | "failed"; workflow_run_id: string | null; response_status: number | null; error_code: string | null; created_at: string };
type Created = { webhook: { id: string; url: string }; secret: string; signing: { algorithm: string; key: string; message: string; headers: Record<string,string> }; warning: string };

export function WorkflowWebhookManager({ organizationId, workflowId, canManage }: {
  organizationId: string; workflowId: string; canManage: boolean;
}) {
  const [triggers, setTriggers] = useState<Trigger[]>([]);
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [setupRequired, setSetupRequired] = useState(false);
  const [created, setCreated] = useState<Record<string, Created>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const endpoint = "/api/organizations/" + organizationId + "/workflows/" + workflowId + "/webhooks";

  const refresh = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Configuration indisponible.");
    setTriggers(data.triggers ?? []);
    setWebhooks(data.webhooks ?? []);
    setDeliveries(data.deliveries ?? []);
    setSetupRequired(data.setupRequired === true);
  }, [endpoint]);

  useEffect(() => { void refresh().catch(cause => setError(cause instanceof Error ? cause.message : "Erreur de chargement.")); }, [refresh]);

  async function provision(triggerNodeId: string) {
    if (busy) return;
    setBusy(triggerNodeId); setError(""); setNotice(""); setCreated(current => { const next = { ...current }; delete next[triggerNodeId]; return next; });
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ triggerNodeId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Création impossible.");
      setCreated(current => ({ ...current, [triggerNodeId]: data }));
      await refresh();
      setNotice("Accès webhook généré. Copiez le secret avant de quitter cette page.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Création impossible."); }
    finally { setBusy(""); }
  }

  async function revoke(triggerNodeId: string) {
    if (busy) return;
    setBusy(triggerNodeId); setError(""); setNotice("");
    try {
      const response = await fetch(endpoint + "?triggerNodeId=" + encodeURIComponent(triggerNodeId), { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Révocation impossible.");
      setCreated(current => { const next = { ...current }; delete next[triggerNodeId]; return next; });
      await refresh(); setNotice("Webhook révoqué. Les anciennes signatures ne seront plus acceptées.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Révocation impossible."); }
    finally { setBusy(""); }
  }

  function copy(value: string) {
    void navigator.clipboard.writeText(value).then(() => setNotice("Copié dans le presse-papiers."))
      .catch(() => setError("Copie impossible dans ce navigateur."));
  }

  if (!triggers.length) return null;
  return <section className="workspace-section space-y-4">
    <div className="workspace-section-heading"><div><p className="eyebrow">CONNEXIONS EXTERNES</p><h2>Webhooks entrants</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">Recevez des événements d’un site, d’un logiciel ou d’une API et lancez ce scénario de manière sécurisée.</p></div></div>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    {notice ? <p className="text-sm text-[var(--muted)]" role="status">{notice}</p> : null}
    {setupRequired ? <p className="rounded-xl border border-[var(--line)] p-3 text-sm text-[var(--muted)]">Le schéma des webhooks entrants n’est pas encore installé sur cette base. Le module sera activé après application de la migration de base de données.</p> : null}
    {!setupRequired ? triggers.map(trigger => {
      const webhook = webhooks.find(item => item.trigger_node_id === trigger.id);
      const fresh = created[trigger.id];
      return <article key={trigger.id} className="file-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-semibold">{trigger.label}</h3><p className="text-xs text-[var(--muted)]">Nœud : {trigger.id}</p></div>
          <span className="rounded-full border border-[var(--line)] px-2 py-1 text-xs">{webhook?.active ? "Actif" : "Non configuré"}</span>
        </div>
        {webhook?.active ? <>
          <div className="grid gap-1"><span className="text-xs text-[var(--muted)]">URL de réception</span><code className="break-all text-xs">{webhook.url}</code></div>
          <p className="text-xs text-[var(--muted)]">Dernière réception : {webhook.last_used_at ? new Date(webhook.last_used_at).toLocaleString("fr-FR") : "Aucune"}</p>
        </> : null}
        {webhook ? <div className="space-y-2 border-t border-[var(--line)] pt-3">
          <p className="text-xs font-semibold">Dernières livraisons</p>
          {deliveries.filter(item => item.endpoint_id === webhook.id).slice(0, 5).length
            ? deliveries.filter(item => item.endpoint_id === webhook.id).slice(0, 5).map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{new Date(item.created_at).toLocaleString("fr-FR")}</span>
              <span>{item.status === "accepted" ? "Acceptée" : item.status === "failed" ? "Échec" : "Reçue"} · {item.response_status ?? "—"}</span>
              {item.error_code ? <span className="text-[var(--danger)]">{item.error_code}</span> : null}
            </div>)
            : <p className="text-xs text-[var(--muted)]">Aucune livraison enregistrée.</p>}
        </div> : null}
        {fresh ? <div className="space-y-3 rounded-xl border border-[var(--line)] p-3">
          <p className="text-sm font-semibold">Secret affiché une seule fois</p>
          <p className="break-all rounded-lg bg-[var(--surface-muted)] p-2 font-mono text-xs">{fresh.secret}</p>
          <button type="button" className="quiet-button" onClick={() => copy(fresh.secret)}>Copier le secret</button>
          <div className="grid gap-1"><span className="text-xs text-[var(--muted)]">URL</span><code className="break-all text-xs">{fresh.webhook.url}</code></div>
          <button type="button" className="quiet-button" onClick={() => copy(fresh.webhook.url)}>Copier l’URL</button>
          <p className="text-xs text-[var(--muted)]">{fresh.warning}</p>
          <p className="text-xs text-[var(--muted)]">Signature : HMAC-SHA256, clé = secret brut, message = timestamp + "." + Idempotency-Key + "." + corps JSON brut. En-têtes : X-Pactora-Timestamp, X-Pactora-Signature (v1=hex) et Idempotency-Key.</p>
        </div> : null}
        {canManage ? <div className="flex flex-wrap gap-2">
          <button type="button" className="button-primary" disabled={Boolean(busy)} onClick={() => void provision(trigger.id)}>{busy === trigger.id ? "Génération…" : webhook?.active ? "Renouveler le secret" : "Générer l’accès"}</button>
          {webhook?.active ? <button type="button" className="quiet-button" disabled={Boolean(busy)} onClick={() => void revoke(trigger.id)}>Révoquer</button> : null}
        </div> : null}
      </article>;
    }) : null}
    <p className="text-xs text-[var(--muted)]">Sécurité : corps limité à 48 Ko, horodatage accepté pendant 5 minutes, signature vérifiée en temps constant et clé d’idempotence unique par endpoint.</p>
  </section>;
}
