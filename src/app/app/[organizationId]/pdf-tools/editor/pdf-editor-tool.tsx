"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

// PDFium and its viewer are intentionally split out of the editor's first paint.
// The engine is downloaded only after the user selects a document.
const PDFViewer = dynamic(
  () => import("@embedpdf/viewer-react").then((module) => module.PDFViewer),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex h-full min-h-[560px] items-center justify-center p-8 text-sm"
        role="status"
        aria-live="polite"
      >
        Chargement du moteur PDFium…
      </div>
    ),
  },
);

const MAX_FILE_SIZE = 30 * 1024 * 1024;

const viewerTheme = {
  preference: "system" as const,
  accent: "#4722d9",
  tokens: {
    radius: "14px",
    font: "Manrope, DM Sans, sans-serif",
  },
  light: {
    background: "#f5f6fc",
    surface: "rgba(255,255,255,.92)",
    "surface-raised": "#ffffff",
    canvas: "#eef0f6",
    border: "rgba(23,25,29,.12)",
    text: "#17191d",
    "text-muted": "#626a76",
    hover: "rgba(71,34,217,.08)",
  },
  dark: {
    background: "#171820",
    surface: "rgba(32,33,43,.94)",
    "surface-raised": "rgba(40,42,55,.98)",
    canvas: "#111218",
    border: "rgba(255,255,255,.12)",
    text: "#f5f6fc",
    "text-muted": "#b5b8c5",
    hover: "rgba(185,166,255,.16)",
  },
};

export function PdfEditorTool() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  function chooseFile(nextFile: File | null) {
    setError("");
    if (!nextFile) {
      setFile(null);
      return;
    }
    if (nextFile.type !== "application/pdf" || nextFile.size > MAX_FILE_SIZE) {
      setFile(null);
      setError("Choisissez un fichier PDF valide de 30 Mo maximum.");
      return;
    }
    setFile(nextFile);
  }

  return (
    <section className="workspace-section space-y-4">
      <div className="workspace-section-heading">
        <div>
          <p className="eyebrow">PACTORA PDF STUDIO</p>
          <h2>Éditeur PDF professionnel</h2>
        </div>
      </div>
      <p>
        Sélectionnez et copiez du texte, recherchez dans le document, surlignez,
        soulignez, barrez, ajoutez des commentaires, des formes et des signatures.
        Vous pouvez aussi organiser les pages, remplir des formulaires et appliquer
        une véritable suppression définitive de contenu avec l’outil de masquage.
      </p>
      <label className="field-label" htmlFor="pdf-editor-file">Ouvrir un document PDF</label>
      <input
        id="pdf-editor-file"
        type="file"
        accept="application/pdf,.pdf"
        className="form-input"
        onChange={(event) => {
          const nextFile = event.target.files?.[0] ?? null;
          event.currentTarget.value = "";
          chooseFile(nextFile);
        }}
      />
      <p className="team-governance-note">
        Traitement local dans le navigateur avec le moteur PDFium WebAssembly.
        Le document sélectionné n’est pas téléversé vers PACTORA. Le moteur est
        chargé à la demande après la sélection du fichier.
        Taille maximale : 30 Mo.
      </p>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {file ? (
        <div
          className="overflow-hidden"
          style={{
            height: "min(82vh, 980px)",
            minHeight: "560px",
            border: "1px solid var(--workspace-line, rgba(23,25,29,.12))",
            borderRadius: "18px",
            background: "var(--workspace-panel, #fff)",
            boxShadow: "0 12px 36px rgba(17,18,24,.16)",
          }}
        >
          <PDFViewer
            key={`${file.name}-${file.lastModified}-${file.size}`}
            src={file}
            theme={viewerTheme}
            features={{ redaction: true, measurement: true }}
            style={{ width: "100%", height: "100%" }}
          />
        </div>
      ) : (
        <div
          className="flex min-h-64 items-center justify-center rounded-2xl border border-dashed p-8 text-center"
          style={{
            borderColor: "var(--workspace-line)",
            background: "var(--workspace-panel, #fff)",
          }}
        >
          <div>
            <p className="font-semibold">Votre atelier PDF vous attend</p>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Importez un PDF pour ouvrir les outils de lecture, de sélection,
              d’annotation et d’organisation des pages.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
