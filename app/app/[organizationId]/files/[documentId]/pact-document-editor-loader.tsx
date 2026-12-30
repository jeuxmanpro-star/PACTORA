"use client";

import dynamic from "next/dynamic";
import { WorkspaceStudioLoading } from "@/app/app/workspace-studio-loading";

const PactDocumentEditor = dynamic(
  () => import("./pact-document-editor").then((module) => module.PactDocumentEditor),
  {
    ssr: false,
    loading: () => <WorkspaceStudioLoading title="Chargement de l’éditeur .pact" description="Préparation du canevas documentaire et des outils d’édition…" />,
  },
);

export function PactDocumentEditorLoader({ organizationId, documentId }: {
  organizationId: string;
  documentId: string;
}) {
  return <PactDocumentEditor organizationId={organizationId} documentId={documentId} />;
}
