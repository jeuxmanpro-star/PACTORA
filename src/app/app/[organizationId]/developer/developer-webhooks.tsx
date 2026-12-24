"use client";

import { useEffect, useState } from "react";

type Endpoint = { id: string; name: string; endpoint_url: string; subscribed_events: string[]; is_active: boolean; created_at: string };
const events = [
  ["form.response.created","Nouvelle réponse de formulaire"],
  ["document.created","Document créé"],
  ["document.issued","Document émis"],
  ["payment.recorded","Paiement enregistré"],
  ["contract.updated","Contrat modifié"],
];

export function DeveloperWebhooks({ organizationId }: { organizationId: string }) {
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [selected, setSelected] = useState<string[]>(["form.response.created"]);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const response = await fetch(`/api/organizations/${organizationId}/developer/webhooks`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Chargement impossible.");
    setEndpoints(data.endpoints || []);
  }

  useEffect(() => {
    let active = true;
    fetch(`/api/organizations/${organizationId}/developer/webhooks`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Chargement impossible.");
        if (active) setEndpoints(data.endpoints || []);
      }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); });
    return () => { active = false; };
  }, [organizationId]);

  async function createEndpoint(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSecret("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/developer/webhooks`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, url, events: selected }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Création impossible.");
      setSecret(data.secret); setName(""); setUrl(""); await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création impossible.");
    } finally { setBusy(false); }
  }

  async function disable(id: string) {
    if (!window.confirm("Désactiver définitivement ce webhook ?")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/developer/webhooks`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
      });
      const data = await response.json();
      if (!response.ok || !data.disabled) throw new Error(data.error || "Désactivation impossible.");
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Désactivation impossible."); }
    finally { setBusy(false); }
  }

  return <section className="workspace-section space-y-5">
    <form className="file-card space-y-4 p-5" onSubmit={createEndpoint}>
      <div><h2 className="font-semibold">Enregistrer un webhook</h2><p className="mt-1 text-sm text-[var(--muted)]">Les événements seront envoyés en POST JSON avec une signature HMAC. Le secret n’est affiché qu’une seule fois.</p></div>
      <label className="block text-sm">Nom<input className="mt-1 w-full" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Mon application" /></label>
      <label className="block text-sm">URL HTTPS<input className="mt-1 w-full" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://exemple.com/webhooks/pactora" /></label>
      <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium">Événements à recevoir</legend>{events.map(([key,label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(key)} onChange={(e) => setSelected((old) => e.target.checked ? [...old,key] : old.filter((item) => item !== key))} />{label}</label>)}</fieldset>
      <button className="button-primary" disabled={busy || !name.trim() || !url.trim() || !selected.length}>Créer le webhook</button>
    </form>
    {secret ? <div className="file-card space-y-3 border-amber-400 p-4"><strong>Secret de signature — copiez-le maintenant</strong><code className="block break-all rounded-lg bg-[var(--surface-raised)] p-3 text-sm">{secret}</code><button className="quiet-button" type="button" onClick={() => navigator.clipboard.writeText(secret)}>Copier le secret</button><p className="text-xs text-[var(--muted)]">Conservez ce secret côté serveur dans votre application destinataire. PACTORA conserve une version chiffrée pour signer les livraisons.</p></div> : null}
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    <div className="workspace-section-heading"><div><p className="eyebrow">DESTINATIONS</p><h2>Webhooks ({endpoints.length})</h2></div></div>
    {endpoints.length ? <div className="space-y-2">{endpoints.map((endpoint) => <article key={endpoint.id} className="file-card flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-0"><strong>{endpoint.name}</strong><p className="break-all font-mono text-xs text-[var(--muted)]">{endpoint.endpoint_url}</p><p className="text-xs text-[var(--muted)]">{endpoint.subscribed_events.join(" · ")}</p></div>{endpoint.is_active ? <button className="quiet-button" type="button" disabled={busy} onClick={() => disable(endpoint.id)}>Désactiver</button> : <span className="document-status">Désactivé</span>}</article>)}</div> : <div className="workspace-empty"><h3>Aucun webhook.</h3><p>Ajoutez une destination HTTPS pour recevoir les événements de PACTORA.</p></div>}
  </section>;
}
