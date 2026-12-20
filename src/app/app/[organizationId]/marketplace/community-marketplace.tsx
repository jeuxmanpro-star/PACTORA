"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Listing = {
  id: string;
  title: string;
  description: string;
  creator_name: string;
  category: string;
  version: string;
  license: string;
  download_count: number | string;
  published_at: string;
};

const categoryLabels: Record<string, string> = {
  document_template: "Modèle documentaire",
  stamp_pack: "Pack de tampons",
  signature_pack: "Pack de signatures",
  brand_kit: "Identité visuelle",
  business_pack: "Pack entreprise",
  education_pack: "Pack éducatif",
  other: "Autre ressource",
};

const licenseLabels: Record<string, string> = {
  "CC0-1.0": "CC0 1.0",
  "CC-BY-4.0": "CC BY 4.0",
  "CC-BY-SA-4.0": "CC BY-SA 4.0",
  MIT: "MIT",
  "Apache-2.0": "Apache 2.0",
  proprietary: "Propriétaire",
};

export function CommunityMarketplace({
  organizationId,
  listings,
  canPublish,
}: {
  organizationId: string;
  listings: Listing[];
  canPublish: boolean;
}) {
  const router = useRouter();
  const [publishing, setPublishing] = useState(false);
  const [installing, setInstalling] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (publishing) return;
    setPublishing(true);
    setError("");
    setMessage("");
    try {
      const form = new FormData(event.currentTarget);
      const response = await fetch(`/api/organizations/${organizationId}/marketplace/publish`, {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Publication impossible.");
      setMessage("Votre paquet .pact est publié. Il est maintenant visible dans le catalogue.");
      event.currentTarget.reset();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Publication impossible.");
    } finally {
      setPublishing(false);
    }
  }

  async function install(packageId: string) {
    if (installing) return;
    setInstalling(packageId);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/marketplace/${packageId}/install`, {
        method: "POST",
        credentials: "same-origin",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Installation impossible.");
      setMessage("Ressource installée dans le coffre privé. Ouverture du document…");
      router.push(`/app/${organizationId}/files/${result.documentId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Installation impossible.");
    } finally {
      setInstalling(null);
    }
  }

  return (
    <div className="grid gap-5">
      {canPublish ? (
        <section className="workspace-section">
          <div className="workspace-section-heading">
            <div><p className="eyebrow">CONTRIBUTEURS</p><h2>Publier une ressource .pact</h2></div>
            <span className="text-xs opacity-65">Validation automatique du paquet</span>
          </div>
          <form onSubmit={publish} className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="grid gap-1 text-sm">Fichier .pact
              <input name="file" type="file" accept=".pact,application/vnd.pactora.document" required className="rounded-xl border p-3" />
            </label>
            <label className="grid gap-1 text-sm">Titre de la ressource
              <input name="title" required minLength={3} maxLength={120} placeholder="Ex. Kit de facturation moderne" className="rounded-xl border p-3" />
            </label>
            <label className="grid gap-1 text-sm">Nom du créateur
              <input name="creatorName" required minLength={2} maxLength={80} placeholder="Nom affiché dans le marketplace" className="rounded-xl border p-3" />
            </label>
            <label className="grid gap-1 text-sm">Catégorie
              <select name="category" required defaultValue="document_template" className="rounded-xl border p-3">
                <option value="document_template">Modèle documentaire</option>
                <option value="stamp_pack">Pack de tampons</option>
                <option value="signature_pack">Pack de signatures</option>
                <option value="brand_kit">Identité visuelle</option>
                <option value="business_pack">Pack entreprise</option>
                <option value="education_pack">Pack éducatif</option>
                <option value="other">Autre ressource</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">Version
              <input name="version" defaultValue="1.0.0" pattern="[0-9]+\\.[0-9]+\\.[0-9]+([+-][a-zA-Z0-9.-]+)?" required className="rounded-xl border p-3" />
            </label>
            <label className="grid gap-1 text-sm">Licence
              <select name="license" required defaultValue="CC-BY-4.0" className="rounded-xl border p-3">
                <option value="CC0-1.0">CC0 1.0</option>
                <option value="CC-BY-4.0">CC BY 4.0</option>
                <option value="CC-BY-SA-4.0">CC BY-SA 4.0</option>
                <option value="MIT">MIT</option>
                <option value="Apache-2.0">Apache 2.0</option>
                <option value="proprietary">Propriétaire</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm md:col-span-2">Description
              <textarea name="description" required minLength={20} maxLength={2000} rows={3} placeholder="Décrivez le contenu, les usages et les éléments inclus dans ce paquet." className="rounded-xl border p-3" />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
              <p className="max-w-2xl text-xs opacity-65">Seuls les fichiers .pact valides sont acceptés. Le manifeste, les ressources et les empreintes sont vérifiés avant stockage privé.</p>
              <button type="submit" disabled={publishing} className="primary-button">{publishing ? "Validation et publication…" : "Publier dans le marketplace ↗"}</button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">COMMUNAUTÉ PACTORA</p><h2>Ressources publiées</h2></div>
          <span>{listings.length} ressource(s)</span>
        </div>
        {listings.length ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {listings.map((item) => (
              <article key={item.id} className="file-card flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide opacity-65">{categoryLabels[item.category] ?? "Ressource"}</span>
                  <span className="text-xs opacity-60">v{item.version}</span>
                </div>
                <div><h3 className="text-base font-semibold">{item.title}</h3><p className="mt-1 text-sm opacity-75">{item.description}</p></div>
                <div className="mt-auto grid grid-cols-2 gap-2 border-t pt-3 text-xs opacity-70">
                  <span>Créé par {item.creator_name}</span><span className="text-right">{licenseLabels[item.license] ?? item.license}</span>
                  <span>{Number(item.download_count).toLocaleString("fr-FR")} installation(s)</span>
                  <span className="text-right">{new Date(item.published_at).toLocaleDateString("fr-FR")}</span>
                </div>
                <button type="button" className="quiet-button" disabled={installing !== null} onClick={() => void install(item.id)}>
                  {installing === item.id ? "Installation…" : "Installer dans mon coffre ↗"}
                </button>
              </article>
            ))}
          </div>
        ) : <p className="workspace-empty mt-4">Aucune ressource communautaire publiée pour le moment. Publiez le premier paquet .pact de votre organisation.</p>}
      </section>
      {message ? <p className="success-text" role="status">{message}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </div>
  );
}
