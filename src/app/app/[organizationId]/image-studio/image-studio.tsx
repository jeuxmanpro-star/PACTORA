"use client";

import dynamic from "next/dynamic";
import { useState, type ChangeEvent } from "react";

const ImageEditor = dynamic(
  () => import("@ascentsparksoftware/react-image-editor").then((module) => module.ImageEditor),
  {
    ssr: false,
    loading: () => <div className="file-card p-8 text-sm">Chargement de l’atelier graphique…</div>,
  },
);

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export function ImageStudio() {
  const [source, setSource] = useState<File | null>(null);
  const [edited, setEdited] = useState<Blob | null>(null);
  const [message, setMessage] = useState("");

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    setEdited(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setMessage("Choisissez un fichier image valide.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage("L’image dépasse la limite de 25 Mo.");
      return;
    }
    setSource(file);
    setMessage("Image chargée. Les retouches restent dans votre navigateur.");
  }

  function downloadEditedImage() {
    if (!edited) return;
    const url = URL.createObjectURL(edited);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-image-retouchee.png";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="file-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-semibold">Importer une image</h2>
          <p className="mt-1 text-sm">PNG, JPEG, WebP et autres formats pris en charge par votre navigateur · 25 Mo maximum.</p>
        </div>
        <label className="button-primary cursor-pointer">
          Choisir une image
          <input className="sr-only" type="file" accept="image/*" onChange={selectImage} />
        </label>
      </div>
      {message ? <p className="text-sm" role="status">{message}</p> : null}
      {source ? (
        <>
          <div className="overflow-hidden rounded-xl border" style={{ minHeight: 620 }}>
            <ImageEditor
              src={source}
              mode="full"
              heading="Atelier image PACTORA"
              baseColor="#f4f6f9"
              accentColor="#176b59"
              themeMode="light"
              showDownload={false}
              showCommit
              commitLabel="Valider la retouche"
              exportFormats={["png", "jpeg", "webp", "svg", "pdf"]}
              onSaved={(blob) => {
                setEdited(blob);
                setMessage("Retouche prête. Téléchargez le résultat ou continuez à modifier l’image.");
              }}
              onImageLoaded={() => setMessage("Image prête à être retouchée.")}
              onError={() => setMessage("Une erreur est survenue pendant le traitement de l’image. Essayez un autre fichier.")}
            />
          </div>
          {edited ? (
            <div className="file-card flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-sm">Votre image retouchée est prête.</p>
              <button className="button-primary" type="button" onClick={downloadEditedImage}>Télécharger l’image</button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="file-card p-10 text-center">
          <p className="font-semibold">Votre espace de création vous attend</p>
          <p className="mt-2 text-sm">Importez une image pour ouvrir les outils de recadrage, filtres, dessin, texte, formes et calques.</p>
        </div>
      )}
    </section>
  );
}
