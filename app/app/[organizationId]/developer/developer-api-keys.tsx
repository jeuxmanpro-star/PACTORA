"use client";

import { useEffect, useState } from "react";

type ApiKey = { id: string; name: string; key_prefix: string; permissions: string[]; last_used_at: string | null; expires_at: string | null; revoked_at: string | null; created_at: string };
const scopes = [
  ["documents:read","Lire les documents"],["documents:write","Créer et modifier les documents"],
  ["contacts:read","Lire les contacts"],["contacts:write","Créer et modifier les contacts"],
  ["forms:read","Lire les formulaires"],["forms:write","Gérer les formulaires"],["events:read","Lire les événements API"],
];

export function DeveloperApiKeys({ organizationId }: { organizationId: string }) {
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [name, setName] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [permissions, setPermissions] = useState<string[]>(["documents:read"]);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    const response = await fetch(`/api/organizations/${organizationId}/developer/api-keys`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Chargement impossible.");
    setKeys(data.keys || []);
  }
  useEffect(() => { let active = true; fetch(`/api/organizations/${organizationId}/developer/api-keys`, { cache: "no-store" }).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); if (active) setKeys(d.keys || []); }).catch((e) => { if (active) setError(e.message || "Chargement impossible."); }); return () => { active = false; }; }, [organizationId]);
  async function createKey(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setSecret("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/developer/api-keys`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, permissions, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Création impossible.");
      setSecret(data.secret); setName(""); setExpiresAt(""); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Création impossible."); } finally { setBusy(false); }
  }
  async function revoke(id: string) {
    if (!window.confirm("Révoquer définitivement cette clé API ?")) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/developer/api-keys`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await response.json(); if (!response.ok || !data.revoked) throw new Error(data.error || "Révocation impossible.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Révocation impossible."); } finally { setBusy(false); }
  }
  return <section className="workspace-section space-y-5">
    <form className="file-card space-y-4 p-5" onSubmit={createKey}>
      <div><h2 className="font-semibold">Créer une clé d’accès</h2><p className="mt-1 text-sm text-[var(--muted)]">Les clés sont limitées aux permissions choisies. Le secret complet ne sera affiché qu’une seule fois.</p></div>
      <label className="block text-sm">Nom de la clé<input className="mt-1 w-full" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Intégration comptabilité" /></label>
      <label className="block text-sm">Expiration (facultative)<input className="mt-1 w-full" type="date" min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /><span className="mt-1 block text-xs text-[var(--muted)]">Sans date, la clé reste active jusqu’à sa révocation.</span></label>
      <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium">Permissions</legend>{scopes.map(([scope,label]) => <label key={scope} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={permissions.includes(scope)} onChange={(e) => setPermissions((old) => e.target.checked ? [...old,scope] : old.filter((x) => x !== scope))} />{label}</label>)}</fieldset>
      <button className="button-primary" disabled={busy || !name.trim() || !permissions.length}>Créer la clé</button>
    </form>
    {secret ? <div className="file-card space-y-3 border-amber-400 p-4"><strong>Copiez votre clé maintenant</strong><code className="block break-all rounded-lg bg-[var(--surface-raised)] p-3 text-sm">{secret}</code><button className="quiet-button" type="button" onClick={() => navigator.clipboard.writeText(secret)}>Copier la clé</button><p className="text-xs text-[var(--muted)]">PACTORA ne conserve que son empreinte cryptographique. Fermez cette fenêtre après avoir stocké le secret dans un gestionnaire sécurisé.</p></div> : null}
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
    <div className="workspace-section-heading"><div><p className="eyebrow">ACCÈS EXISTANTS</p><h2>Clés API ({keys.length})</h2></div></div>
    {keys.length ? <div className="space-y-2">{keys.map((key) => <article key={key.id} className="file-card flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-0"><strong>{key.name}</strong><p className="font-mono text-xs text-[var(--muted)]">{key.key_prefix}••••••••</p><p className="text-xs text-[var(--muted)]">{key.permissions.join(" · ")} · {key.expires_at ? "Expire le " + new Date(key.expires_at).toLocaleDateString("fr-FR") : "Sans expiration"} · {key.revoked_at ? "Révoquée" : key.expires_at && new Date(key.expires_at) <= new Date() ? "Expirée" : key.last_used_at ? "Utilisée le " + new Date(key.last_used_at).toLocaleString("fr-FR") : "Jamais utilisée"}</p></div>{!key.revoked_at && !(key.expires_at && new Date(key.expires_at) <= new Date()) ? <button className="quiet-button" type="button" disabled={busy} onClick={() => revoke(key.id)}>Révoquer</button> : <span className="document-status">{key.revoked_at ? "Révoquée" : "Expirée"}</span>}</article>)}</div> : <div className="workspace-empty"><h3>Aucune clé API.</h3><p>Créez une clé dédiée à chaque intégration, avec le minimum de permissions nécessaires.</p></div>}
  </section>;
}
