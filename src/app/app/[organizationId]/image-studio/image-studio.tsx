"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_LIBRARY_BYTES = 8 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const ImageEditor = dynamic(
  () => import("@ascentsparksoftware/react-image-editor").then((module) => module.ImageEditor),
  {
    ssr: false,
    loading: () => (
      <div className="file-card flex min-h-[460px] items-center justify-center p-8" role="status">
        Chargement de l’atelier graphique…
      </div>
    ),
  },
);

export function ImageStudio({ organizationId, canManageAssets }: { organizationId: string; canManageAssets: boolean }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [message, setMessage] = useState("Importez une image pour ouvrir l’éditeur graphique complet.");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [removingBackground, setRemovingBackground] = useState(false);
  const [backgroundProgress, setBackgroundProgress] = useState("");
  const [assetCategory, setAssetCategory] = useState<"other" | "background">("other");
  const [projects, setProjects] = useState<Array<{ id: string; name: string; sizeBytes: number; createdAt: string; url: string | null }>>([]);
  const [libraryAssets, setLibraryAssets] = useState<Array<{ id: string; name: string; mimeType: string; sizeBytes: number; category: string; url: string | null }>>([]);
  const [openingAssetId, setOpeningAssetId] = useState<string | null>(null);
  const [projectSaving, setProjectSaving] = useState(false);
  const [projectMessage, setProjectMessage] = useState("");
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editingProjectName, setEditingProjectName] = useState("");
  const [projectActionId, setProjectActionId] = useState<string | null>(null);
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const removalControllerRef = useRef<AbortController | null>(null);
  const removalGenerationRef = useRef(0);

  useEffect(() => {
    let active = true;
    void fetch(`/api/organizations/${organizationId}/document-assets`, { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("La bibliothèque de projets est momentanément indisponible.");
        return response.json() as Promise<{ assets?: Array<{ id: string; name: string; category: string; mimeType: string; sizeBytes: number; createdAt: string; url: string | null }> }>;
      })
      .then((result) => { if (active) { const assets = result.assets ?? []; setProjects(assets.filter((asset) => asset.category === "project").map((asset) => ({ id: asset.id, name: asset.name, sizeBytes: asset.sizeBytes, createdAt: asset.createdAt, url: asset.url }))); setLibraryAssets(assets.filter((asset) => asset.category !== "project" && ["image/png", "image/jpeg", "image/webp"].includes(asset.mimeType)).map((asset) => ({ id: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, category: asset.category, url: asset.url }))); } })
      .catch(() => { if (active) setProjectMessage("Impossible de charger les projets enregistrés."); });
    return () => {
      active = false;
      removalGenerationRef.current += 1;
      removalControllerRef.current?.abort();
      removalControllerRef.current = null;
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, [organizationId]);

  async function openLibraryAsset(asset: { id: string; name: string; mimeType: string; url: string | null }) {
    if (!asset.url || openingAssetId) return;
    setOpeningAssetId(asset.id);
    setError("");
    setMessage("Chargement de la ressource privée dans l’atelier…");
    try {
      const response = await fetch(asset.url, { credentials: "omit", cache: "no-store" });
      if (!response.ok) throw new Error("La ressource n’a pas pu être téléchargée depuis le coffre.");
      const blob = await response.blob();
      if (!SUPPORTED_IMAGE_TYPES.has(blob.type) || blob.size < 1 || blob.size > MAX_IMAGE_BYTES) {
        throw new Error("Le fichier du coffre n’est pas une image prise en charge ou dépasse 25 Mo.");
      }
      const file = new File([blob], asset.name + (blob.type === "image/jpeg" ? ".jpg" : blob.type === "image/webp" ? ".webp" : ".png"), { type: blob.type });
      removalGenerationRef.current += 1;
      removalControllerRef.current?.abort();
      removalControllerRef.current = null;
      setRemovingBackground(false);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;
      sourceFileRef.current = file;
      setImageUrl(nextUrl);
      setFileName(file.name);
      setMessage("Ressource chargée depuis le coffre privé. Vous pouvez maintenant la modifier, la détourer ou la réenregistrer.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’ouvrir cette ressource.");
      setMessage("");
    } finally {
      setOpeningAssetId(null);
    }
  }

  async function saveEditableProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size < 1 || file.size > MAX_LIBRARY_BYTES || (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json")) {
      setProjectMessage("Choisissez un modèle JSON PACTORA de 8 Mo maximum.");
      return;
    }
    setProjectSaving(true);
    setProjectMessage("Vérification et sauvegarde du projet dans le coffre privé…");
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("category", "project");
      form.set("name", file.name.replace(/\.json$/i, "").slice(0, 120) || "Projet Image Studio");
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, { method: "POST", body: form, credentials: "same-origin" });
      const result = await response.json() as { error?: string; asset?: { id: string; name: string; sizeBytes: number; createdAt: string; url: string | null } };
      if (!response.ok || !result.asset) throw new Error(result.error || "Le projet n’a pas pu être enregistré.");
      setProjects((current) => [{ id: result.asset!.id, name: result.asset!.name, sizeBytes: result.asset!.sizeBytes, createdAt: result.asset!.createdAt, url: result.asset!.url }, ...current.filter((item) => item.id !== result.asset!.id)]);
      setProjectMessage("Projet natif enregistré. Téléchargez-le plus tard puis ouvrez-le avec « Importer un modèle » dans l’éditeur.");
    } catch (cause) {
      setProjectMessage(cause instanceof Error ? cause.message : "Échec de la sauvegarde du projet.");
    } finally {
      setProjectSaving(false);
    }
  }

  async function renameProject(projectId: string) {
    const name = editingProjectName.trim();
    if (!name || name.length > 120 || projectActionId) return;
    setProjectActionId(projectId);
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/document-assets", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ id: projectId, name, category: "project" }),
      });
      const result = await response.json() as { error?: string; asset?: { id: string; name: string; sizeBytes: number; createdAt: string; url: string | null } };
      if (!response.ok || !result.asset) throw new Error(result.error || "Le renommage a échoué.");
      setProjects((current) => current.map((project) => project.id === projectId
        ? { id: result.asset!.id, name: result.asset!.name, sizeBytes: result.asset!.sizeBytes, createdAt: result.asset!.createdAt, url: result.asset!.url }
        : project));
      setEditingProjectId(null);
      setProjectMessage("Nom du projet mis à jour.");
    } catch (cause) {
      setProjectMessage(cause instanceof Error ? cause.message : "Impossible de renommer ce projet.");
    } finally { setProjectActionId(null); }
  }

  async function deleteProject(projectId: string) {
    if (projectActionId) return;
    setProjectActionId(projectId);
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/document-assets", {
        method: "DELETE", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ id: projectId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "La suppression a échoué.");
      setProjects((current) => current.filter((project) => project.id !== projectId));
      setConfirmDeleteProjectId(null);
      setProjectMessage("Projet supprimé du coffre privé.");
    } catch (cause) {
      setProjectMessage(cause instanceof Error ? cause.message : "Impossible de supprimer ce projet.");
    } finally { setProjectActionId(null); }
  }
  async function saveEditableProjectBlob(blob: Blob) {
    if (blob.type !== "application/json" || blob.size < 1 || blob.size > MAX_LIBRARY_BYTES) {
      setProjectMessage("Le modèle JSON dépasse 8 Mo ou n’a pas le format attendu. Réduisez le projet puis réessayez.");
      return;
    }
    if (projectSaving) return;
    setProjectSaving(true);
    setProjectMessage("Enregistrement du modèle éditable dans le coffre privé…");
    try {
      const baseName = fileName.replace(/\\.[^.]+$/, "").trim() || "projet-image";
      const file = new File([blob], baseName + ".pactora-image.json", { type: "application/json" });
      const form = new FormData();
      form.set("file", file);
      form.set("category", "project");
      form.set("name", (baseName + " — projet éditable").slice(0, 120));
      const response = await fetch("/api/organizations/" + organizationId + "/document-assets", {
        method: "POST", body: form, credentials: "same-origin",
      });
      const result = await response.json() as { error?: string; asset?: { id: string; name: string; sizeBytes: number; createdAt: string; url: string | null } };
      if (!response.ok || !result.asset) throw new Error(result.error || "Le coffre a refusé le projet éditable.");
      setProjects((current) => [result.asset!, ...current.filter((item) => item.id !== result.asset!.id)]);
      setProjectMessage("Projet éditable enregistré dans le coffre privé. Vous pouvez le télécharger et le rouvrir plus tard avec « Charger un modèle ».");
    } catch (cause) {
      setProjectMessage(cause instanceof Error ? cause.message : "Impossible d’enregistrer le projet éditable.");
    } finally {
      setProjectSaving(false);
    }
  }

  function handleEditorExported(blob: Blob) {
    // The editor calls this after an export; only its native JSON scene is persisted.
    // Raster/PDF exports remain downloads and are never silently uploaded as projects.
    if (blob.type === "application/json") void saveEditableProjectBlob(blob);
  }

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file) return;

    if (!SUPPORTED_IMAGE_TYPES.has(file.type)) {
      setError("Format non pris en charge. Utilisez une image PNG, JPEG ou WebP.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("L’image dépasse la limite de 25 Mo.");
      return;
    }

    removalGenerationRef.current += 1;
    removalControllerRef.current?.abort();
    removalControllerRef.current = null;
    setRemovingBackground(false);
    setBackgroundProgress("");

    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const nextUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextUrl;
    sourceFileRef.current = file;
    setImageUrl(nextUrl);
    setFileName(file.name);
    setBackgroundProgress("");
    setError("");
    setMessage("Image chargée localement. Vos retouches restent dans ce navigateur jusqu’à leur enregistrement.");
  }

  async function removeBackgroundLocally() {
    const source = sourceFileRef.current;
    if (!source || removingBackground || saving) return;

    const generation = ++removalGenerationRef.current;
    const controller = new AbortController();
    removalControllerRef.current?.abort();
    removalControllerRef.current = controller;
    setRemovingBackground(true);
    setError("");
    setBackgroundProgress("Chargement du moteur IA local…");
    setMessage("Détourage en cours sur cet appareil. L’image source n’est pas envoyée à PACTORA.");

    try {
      const { removeBackground } = await import("@bg0/browser");
      if (controller.signal.aborted || generation !== removalGenerationRef.current) return;

      const result = await removeBackground(source, {
        quality: "quality",
        signal: controller.signal,
        onProgress: (event) => {
          if (controller.signal.aborted || generation !== removalGenerationRef.current) return;
          setBackgroundProgress(`${event.message} · ${Math.round(event.progress * 100)} %`);
        },
      });
      if (controller.signal.aborted || generation !== removalGenerationRef.current) return;
      if (result.blob.type !== "image/png") throw new Error("Le moteur n’a pas produit un PNG transparent valide.");
      if (result.blob.size > MAX_IMAGE_BYTES) throw new Error("Le PNG détouré dépasse la limite de 25 Mo.");

      const nextUrl = URL.createObjectURL(result.blob);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = nextUrl;
      sourceFileRef.current = new File(
        [result.blob],
        `${source.name.replace(/\.[^.]+$/, "")}-sans-fond.png`,
        { type: "image/png" },
      );
      setImageUrl(nextUrl);
      setFileName(sourceFileRef.current.name);
      setBackgroundProgress("");
      setMessage("Détourage IA terminé. Le PNG transparent est maintenant ouvert dans l’éditeur : vous pouvez corriger, ajouter des calques et exporter.");
    } catch (cause) {
      if (!controller.signal.aborted && generation === removalGenerationRef.current) {
        setError(cause instanceof Error ? cause.message : "Le détourage IA a échoué. Réessayez ou utilisez l’atelier de détourage manuel.");
        setBackgroundProgress("");
        setMessage("");
      }
    } finally {
      if (removalControllerRef.current === controller) {
        removalControllerRef.current = null;
        setRemovingBackground(false);
      }
    }
  }

  function cancelBackgroundRemoval() {
    removalGenerationRef.current += 1;
    removalControllerRef.current?.abort();
    removalControllerRef.current = null;
    setRemovingBackground(false);
    setBackgroundProgress("");
    setMessage("Détourage annulé. L’image source est conservée.");
  }

  async function saveToLibrary(blob: Blob) {
    if (!SUPPORTED_IMAGE_TYPES.has(blob.type)) {
      setError("Choisissez PNG, JPEG ou WebP dans les options d’export pour enregistrer cette création.");
      return;
    }
    if (blob.size > MAX_LIBRARY_BYTES) {
      setError("Le résultat dépasse la limite de 8 Mo de la bibliothèque. Réduisez sa résolution ou sa qualité puis réessayez.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("Enregistrement sécurisé dans la bibliothèque de ressources…");
    try {
      const baseName = fileName.replace(/\.[^.]+$/, "").trim() || "creation";
      const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
      const file = new File([blob], `${baseName}-retouchee.${extension}`, { type: blob.type });
      const form = new FormData();
      form.set("file", file);
      form.set("category", assetCategory);
      form.set("name", `${baseName} — retouchée`.slice(0, 120));
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const result = await response.json() as {
        error?: string;
        asset?: { id: string; name: string; mimeType: string; sizeBytes: number; category: string; url: string | null };
      };
      if (!response.ok || !result.asset) {
        throw new Error(result.error || "La bibliothèque a refusé cet enregistrement.");
      }
      setLibraryAssets((current) => [{
        id: result.asset!.id,
        name: result.asset!.name,
        mimeType: result.asset!.mimeType,
        sizeBytes: result.asset!.sizeBytes,
        category: result.asset!.category,
        url: result.asset!.url,
      }, ...current.filter((asset) => asset.id !== result.asset!.id)]);
      setMessage("Création enregistrée dans la bibliothèque privée de l’organisation. Elle apparaît maintenant dans les ressources et peut être rouverte sans nouvel import.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer cette création. Réessayez.");
      setMessage("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="file-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-semibold">Éditeur graphique professionnel</h2>
          <p className="mt-1 text-sm">
            Recadrage, rotation, ajustements, filtres, dessin, texte, formes, calques, groupes, caviardage et export.
          </p>
        </div>
        <label className="text-sm">Enregistrer comme ressource<select className="ml-2 rounded-lg border border-[var(--line)] p-2" value={assetCategory} onChange={(event) => setAssetCategory(event.target.value as "other" | "background")}><option value="other">Image réutilisable</option>{canManageAssets ? <option value="background">Fond / filigrane de document</option> : null}</select></label>
        {imageUrl ? <p className="text-xs text-[var(--muted)]">Le moteur choisit automatiquement le modèle adapté à votre appareil (GPU ou processeur), avec solution de repli si nécessaire.</p> : null}
        {imageUrl && sourceFileRef.current ? (
          <button type="button" className="button-primary" onClick={removeBackgroundLocally} disabled={removingBackground || saving}>
            {removingBackground ? "Détourage en cours…" : "Détourer le sujet avec l’IA"}
          </button>
        ) : null}
        {removingBackground ? (
          <button type="button" className="button-secondary" onClick={cancelBackgroundRemoval}>Annuler le détourage</button>
        ) : null}
        <label className="button-primary cursor-pointer">
          {imageUrl ? "Changer d’image" : "Importer une image"}
          <input
            className="sr-only"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={selectImage}
          />
        </label>
      </div>

      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <p className="text-sm" role="status" aria-live="polite">{message}</p>
      {backgroundProgress ? <p className="text-xs text-[var(--muted)]" role="status" aria-live="polite">{backgroundProgress}</p> : null}

      <section className="file-card space-y-3 p-4" aria-labelledby="image-resource-vault-title">
        <div>
          <h3 id="image-resource-vault-title" className="font-semibold">Ressources déjà enregistrées</h3>
          <p className="text-sm text-[var(--muted)]">Rouvrez un logo, un cachet, une signature ou une image du coffre pour continuer à la retoucher sans la réimporter depuis votre appareil.</p>
        </div>
        {libraryAssets.length ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {libraryAssets.map((asset) => (
              <li key={asset.id} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[var(--line)] p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{asset.name}</p>
                  <p className="text-xs text-[var(--muted)]">{asset.category} · {Math.ceil(asset.sizeBytes / 1024)} Ko</p>
                </div>
                <button type="button" className="button-secondary shrink-0" onClick={() => void openLibraryAsset(asset)} disabled={!asset.url || openingAssetId !== null}>
                  {openingAssetId === asset.id ? "Ouverture…" : "Ouvrir"}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-[var(--muted)]">Aucune image disponible dans le coffre de cette organisation.</p>}
      </section>

      {canManageAssets ? (
        <section className="file-card space-y-3 p-4" aria-labelledby="image-project-vault-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="image-project-vault-title" className="font-semibold">Coffre des projets éditables</h3>
              <p className="text-sm text-[var(--muted)]">Quand vous exportez le modèle JSON depuis l’éditeur, PACTORA enregistre automatiquement une copie éditable dans le coffre privé. L’ajout manuel reste disponible pour restaurer un modèle externe.</p>
            </div>
            <label className="button-secondary cursor-pointer">
              {projectSaving ? "Enregistrement…" : "Ajouter un modèle JSON"}
              <input className="sr-only" type="file" accept=".json,application/json" disabled={projectSaving} onChange={saveEditableProject} />
            </label>
          </div>
          {projectMessage ? <p className="text-sm" role="status" aria-live="polite">{projectMessage}</p> : null}
          {projects.length ? (
            <ul className="divide-y divide-[var(--line)]">
              {projects.map((project) => (
                <li key={project.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    {editingProjectId === project.id ? (
                      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void renameProject(project.id); }}>
                        <input className="min-w-0 flex-1 rounded-lg border border-[var(--line)] px-3 py-2 text-sm" aria-label="Nouveau nom du projet" value={editingProjectName} maxLength={120} onChange={(event) => setEditingProjectName(event.target.value)} autoFocus />
                        <button type="submit" className="button-primary" disabled={projectActionId === project.id || !editingProjectName.trim()}>Enregistrer</button>
                        <button type="button" className="button-secondary" onClick={() => setEditingProjectId(null)} disabled={projectActionId === project.id}>Annuler</button>
                      </form>
                    ) : <p className="truncate text-sm font-medium">{project.name}</p>}
                    <p className="text-xs text-[var(--muted)]">{Math.ceil(project.sizeBytes / 1024)} Ko · {new Date(project.createdAt).toLocaleDateString("fr-FR")}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {project.url ? <a className="text-sm font-medium text-[var(--accent)] underline" href={project.url} download={project.name + ".json"}>Télécharger</a> : <span className="text-xs text-[var(--muted)]">Fichier indisponible</span>}
                    {editingProjectId !== project.id ? <button type="button" className="button-secondary" onClick={() => { setEditingProjectId(project.id); setEditingProjectName(project.name); setConfirmDeleteProjectId(null); }} disabled={projectActionId !== null}>Renommer</button> : null}
                    {confirmDeleteProjectId === project.id ? (
                      <>
                        <span className="text-xs text-[var(--muted)]">Définitif ?</span>
                        <button type="button" className="button-secondary" onClick={() => void deleteProject(project.id)} disabled={projectActionId === project.id}>{projectActionId === project.id ? "Suppression…" : "Confirmer"}</button>
                        <button type="button" className="button-secondary" onClick={() => setConfirmDeleteProjectId(null)} disabled={projectActionId === project.id}>Annuler</button>
                      </>
                    ) : <button type="button" className="button-secondary" onClick={() => { setConfirmDeleteProjectId(project.id); setEditingProjectId(null); }} disabled={projectActionId !== null}>Supprimer</button>}
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-[var(--muted)]">Aucun modèle enregistré pour cette organisation.</p>}
        </section>
      ) : null}

      {imageUrl ? (
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-sm">
          <ImageEditor
            src={imageUrl}
            mode="full"
            width="100%"
            height="min(78vh, 920px)"
            baseColor="#fbfbfa"
            accentColor="#c9343a"
            themeMode="light"
            exportFormats={["png", "jpeg", "webp", "svg", "pdf", "json"]}
            showCommit
            commitLabel={saving ? "Enregistrement…" : "Enregistrer dans ma bibliothèque"}
            showDownload
            onSaved={saveToLibrary}
            onExported={handleEditorExported}
            onImageLoaded={() => {
              setMessage("Image prête. Les retouches sont locales ; vous pouvez les exporter ou les enregistrer dans la bibliothèque.");
              setError("");
            }}
            onError={(editorError) => setError(editorError.message)}
          />
        </div>
      ) : (
        <div className="file-card p-10 text-center">
          <p className="font-semibold">Votre studio de création vous attend</p>
          <p className="mt-2 text-sm">
            Importez un fichier PNG, JPEG ou WebP de 25 Mo maximum. L’image source est ouverte localement :
            elle n’est pas envoyée au serveur PACTORA.
          </p>
        </div>
      )}
      <p className="text-xs text-[var(--muted)]">
        Les créations enregistrées sont stockées dans la bibliothèque privée de l’organisation (8 Mo maximum par fichier).
        L’export direct reste disponible pour conserver une copie sur votre appareil.
      </p>
      <p className="text-xs text-[var(--muted)]">
        Le détourage IA est exécuté localement dans votre navigateur, avec moteur automatique ou modèle Lite et annulation possible.
        Les modèles JSON exportés avec « Enregistrer un modèle » peuvent être ajoutés au coffre privé, puis téléchargés et réimportés avec « Charger un modèle ». Le format JSON du menu Export est une image aplatie et ne remplace pas le modèle éditable. Les projets PSD ne sont pas pris en charge.
      </p>
    </section>
  );
}
