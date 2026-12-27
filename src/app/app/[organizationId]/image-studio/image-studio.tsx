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
  const sourceFileRef = useRef<File | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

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
    setRemovingBackground(true);
    setError("");
    setBackgroundProgress("Chargement du moteur IA local…");
    setMessage("Détourage en cours sur cet appareil. L’image source n’est pas envoyée à PACTORA.");
    try {
      const { removeBackground } = await import("@bg0/browser");
      const result = await removeBackground(source, {
        quality: "quality",
        onProgress: (event) => {
          setBackgroundProgress(`${event.message} · ${Math.round(event.progress * 100)} %`);
        },
      });
      if (result.blob.type !== "image/png") throw new Error("Le moteur n’a pas produit un PNG transparent valide.");
      if (result.blob.size > MAX_IMAGE_BYTES) throw new Error("Le PNG détouré dépasse la limite de 25 Mo.");
      const nextUrl = URL.createObjectURL(result.blob);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = nextUrl;
      sourceFileRef.current = new File(
        [result.blob],
        `${source.name.replace(/\\.[^.]+$/, "")}-sans-fond.png`,
        { type: "image/png" },
      );
      setImageUrl(nextUrl);
      setFileName(sourceFileRef.current.name);
      setBackgroundProgress("");
      setMessage("Détourage IA terminé. Le PNG transparent est maintenant ouvert dans l’éditeur : vous pouvez corriger, ajouter des calques et exporter.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Le détourage IA a échoué. Réessayez ou utilisez l’atelier de détourage manuel.");
      setBackgroundProgress("");
      setMessage("");
    } finally {
      setRemovingBackground(false);
    }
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
      const result = await response.json() as { error?: string; asset?: { id: string } };
      if (!response.ok) throw new Error(result.error || "La bibliothèque a refusé cet enregistrement.");
      setMessage("Création enregistrée dans la bibliothèque privée de l’organisation. Vous pourrez la réutiliser dans vos documents.");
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
        {imageUrl && sourceFileRef.current ? (
          <button type="button" className="button-secondary" onClick={removeBackgroundLocally} disabled={removingBackground || saving}>
            {removingBackground ? "Détourage en cours…" : "Détourer le sujet avec l’IA"}
          </button>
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
            exportFormats={["png", "jpeg", "webp"]}
            showCommit
            commitLabel={saving ? "Enregistrement…" : "Enregistrer dans ma bibliothèque"}
            showDownload
            onSaved={saveToLibrary}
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
        Limites actuelles : le détourage IA automatique, l’ouverture/enregistrement PSD et la sauvegarde d’un projet à calques rééditable ne sont pas activés.
        L’enregistrement dans la bibliothèque produit une image finale aplatie ; l’outil baguette magique reste disponible pour les fonds de couleur uniforme.
      </p>
    </section>
  );
}
