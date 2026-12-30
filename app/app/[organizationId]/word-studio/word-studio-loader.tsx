"use client";

import dynamic from "next/dynamic";

type InitialVersion = {
  documentId: string;
  versionId: string;
  filename: string;
} | null;

const WordStudio = dynamic(
  () => import("./word-studio").then((module) => module.WordStudio),
  {
    ssr: false,
    loading: () => (
      <section
        className="workspace-section"
        aria-busy="true"
        aria-live="polite"
        aria-label="Chargement du Studio Word"
        style={{ display: "grid", gap: 14, minHeight: 280 }}
      >
        <div className="pm-skeleton" style={{ width: 180, height: 12 }} />
        <div className="pm-skeleton" style={{ width: "min(70%, 520px)", height: 28 }} />
        <div
          className="pm-skeleton"
          style={{ width: "100%", minHeight: 190, borderRadius: 14 }}
        />
        <p role="status" style={{ margin: 0, color: "var(--workspace-muted)", fontSize: 12 }}>
          Préparation de l’éditeur Word et de ses outils…
        </p>
      </section>
    ),
  },
);

export function WordStudioLoader(props: {
  organizationId: string;
  initialVersion: InitialVersion;
  canEdit: boolean;
  historicalVersion?: boolean;
}) {
  return <WordStudio {...props} />;
}
