"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export type MarketplacePactListing = {
  id: string;
  title: string;
  description: string;
  creator_name: string;
  category: string;
  version: string;
  license: string;
  download_count: number;
  published_at: string;
};

const categoryLabels: Record<string, string> = {
  document_template: "Modèle documentaire",
  stamp_pack: "Pack de tampons",
  signature_pack: "Pack de signatures",
  brand_kit: "Identité visuelle",
  business_pack: "Pack entreprise",
  education_pack: "Pack éducation",
  other: "Autre ressource",
};

const licenseLabels: Record<string, string> = {
  "CC0-1.0": "CC0 · domaine public",
  "CC-BY-4.0": "CC BY 4.0 · attribution",
  "CC-BY-SA-4.0": "CC BY-SA 4.0 · partage à l’identique",
  MIT: "MIT",
  "Apache-2.0": "Apache 2.0",
  proprietary: "Propriétaire · tous droits réservés",
};

export function MarketplaceStudio({
  organizationId,
  canPublish,
  listings,
}: {
  organizationId: string;
  canPublish: boolean;
  listings: MarketplacePactListing[];
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function publish(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const formElement = event.currentTarget;
    setBusy(true); setError(""); setNotice("");
    const form = new FormData(formElement);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/marketplace/publish`, {
        method: "POST", body: form, credentials: "same-origin",
      });
      const result = await response.json() as { error?: string; message?: string; listing?: { title: string } };
      if (!response.ok) throw new Error(result.error ?? "Publication impossible.");
      setNotice(result.message ?? "Ressource publiée.");
      formElement.reset();
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Publication impossible.");
    } finally { setBusy(false); }
  }

  async function install(packageId: string) {
    if (installing) return;
    setInstalling(packageId); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/marketplace/${packageId}/install`, {
        method: "POST", credentials: "same-origin",
      });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? "Installation impossible.");
      setNotice(result.message ?? "Ressource installée dans le coffre.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Installation impossible.");
    } finally { setInstalling(null); }
  }

  return <div className="space-y-6">
    {canPublish ? <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">ESPACE CRÉATEUR</p><h2>Publier une ressource .pact</h2></div><span>Paquet natif vérifié</span></div>
      <p className="mb-4 max-w-3xl text-sm opacity-75">Publiez un paquet conçu dans Pactora. Le fichier est contrôlé, son empreinte est enregistrée et l’original reste conservé dans un stockage privé. Seuls les paquets .pact valides peuvent être distribués.</p>
      <form onSubmit={publish} className="grid gap-3 md:grid-cols-2">
        <label className="text-sm font-medium">Nom de la ressource<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="title" required minLength={3} maxLength={120} placeholder="Ex. Pack de factures professionnelles" /></label>
        <label className="text-sm font-medium">Nom du créateur / studio<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="creatorName" required minLength={2} maxLength={80} placeholder="Nom affiché dans le marketplace" /></label>
        <label className="text-sm font-medium">Catégorie<select className="mt-1 w-full rounded-xl border px-3 py-2.5" name="category" required defaultValue="document_template">
          <option value="document_template">Modèle documentaire</option><option value="stamp_pack">Pack de tampons</option><option value="signature_pack">Pack de signatures</option><option value="brand_kit">Identité visuelle</option><option value="business_pack">Pack entreprise</option><option value="education_pack">Pack éducation</option><option value="other">Autre ressource</option>
        </select></label>
        <label className="text-sm font-medium">Version<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="version" defaultValue="1.0.0" pattern="[0-9]+\.[0-9]+\.[0-9]+" required /></label>
        <label className="text-sm font-medium md:col-span-2">Description<textarea className="mt-1 w-full rounded-xl border px-3 py-2.5" name="description" required minLength={20} maxLength={2000} rows={3} placeholder="Décrivez le contenu, les usages et ce que l’acheteur ou l’utilisateur pourra faire." /></label>
        <label className="text-sm font-medium">Licence<select className="mt-1 w-full rounded-xl border px-3 py-2.5" name="license" defaultValue="CC-BY-4.0">
          <option value="CC0-1.0">CC0 · domaine public</option><option value="CC-BY-4.0">CC BY 4.0</option><option value="CC-BY-SA-4.0">CC BY-SA 4.0</option><option value="MIT">MIT</option><option value="Apache-2.0">Apache 2.0</option><option value="proprietary">Propriétaire · tous droits réservés</option>
        </select></label>
        <label className="text-sm font-medium">Fichier .pact<input ref={fileRef} className="mt-1 block w-full rounded-xl border px-3 py-2.5 text-sm" name="file" type="file" accept=".pact,application/vnd.pactora.document" required /></label>
        <div className="flex items-end md:col-span-2"><button type="submit" disabled={busy} className="quiet-button">{busy ? "Vérification et publication…" : "Vérifier et publier la ressource ↗"}</button></div>
      </form>
    </section> : <section className="workspace-section"><p className="team-governance-note">La publication est réservée aux responsables de l’organisation. Vous pouvez parcourir et installer les ressources ci-dessous.</p></section>}

    {notice ? <p className="pact-format-success" role="status">{notice}</p> : null}
    {error ? <p className="pact-format-error" role="alert">{error}</p> : null}

    <section className="workspace-section">
      <div className="workspace-section-heading"><div><p className="eyebrow">RESSOURCES COMMUNAUTAIRES</p><h2>Paquets .pact publiés</h2></div><span>{listings.length} ressource(s)</span></div>
      {listings.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {listings.map((item) => <article key={item.id} className="file-card flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold uppercase tracking-wide opacity-65">{categoryLabels[item.category] ?? "Ressource"}</span><span className="text-xs opacity-60">v{item.version}</span></div>
          <h3 className="text-lg font-semibold">{item.title}</h3>
          <p className="text-sm opacity-75">{item.description}</p>
          <div className="mt-auto space-y-1 border-t pt-3 text-xs opacity-70">
            <p>Créé par {item.creator_name}</p><p>{licenseLabels[item.license] ?? item.license} · {item.download_count} installation(s)</p>
          </div>
          <button type="button" className="quiet-button" disabled={installing !== null} onClick={() => install(item.id)}>
            {installing === item.id ? "Installation…" : "Installer dans mon coffre ↗"}
          </button>
        </article>)}
      </div> : <div className="workspace-empty"><h3>Le catalogue communautaire commence ici.</h3><p>Publiez le premier paquet .pact de votre organisation ou revenez découvrir les créations partagées.</p></div>}
    </section>
  </div>;
}
