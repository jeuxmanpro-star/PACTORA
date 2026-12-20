"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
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

export function ImageStudio() {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [message, setMessage] = useState("Importez une image pour ouvrir l’éditeur graphique complet.");
  const [error, setError] = useState("");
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
    setImageUrl(nextUrl);
    setFileName(file.name);
    setError("");
    setMessage("Image chargée localement. Vos retouches restent dans ce navigateur.");
  }

  function downloadResult(blob: Blob) {
    const extensionByMime: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/svg+xml": "svg",
      "application/pdf": "pdf",
    };
    const extension = extensionByMime[blob.type] ?? "png";
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `pactora-${fileName.replace(/\.[^.]+$/, "") || "creation"}-retouchee.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setMessage("Votre création a été exportée. Le fichier original n’a pas été modifié.");
    setError("");
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="file-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-semibold">Éditeur graphique professionnel</h2>
          <p className="mt-1 text-sm">
            Recadrage, rotation, filtres, dessin, texte, formes, masques, calques, groupes et export.
          </p>
        </div>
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

      {imageUrl ? (
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-sm">
          <ImageEditor
            src={imageUrl}
            mode="full"
            width="100%"
            height="min(78vh, 920px)"
            baseColor="#f6f8fc"
            accentColor="#2457d6"
            themeMode="light"
            exportFormats={["png", "jpeg", "webp", "svg", "pdf"]}
            showCommit
            commitLabel="Télécharger ma création"
            showDownload
            onSaved={downloadResult}
            onImageLoaded={() => {
              setMessage("Image prête. Tous les outils disponibles sont activés.");
              setError("");
            }}
            onError={(editorError) => setError(editorError.message)}
          />
        </div>
      ) : (
        <div className="file-card p-10 text-center">
          <p className="font-semibold">Votre studio de création vous attend</p>
          <p className="mt-2 text-sm">
            Importez un fichier PNG, JPEG ou WebP de 25 Mo maximum. L’image est ouverte localement :
            elle n’est pas envoyée au serveur PACTORA.
          </p>
        </div>
      )}
    </section>
  );
}
