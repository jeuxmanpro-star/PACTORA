"use client";

import dynamic from "next/dynamic";
import { WorkspaceStudioLoading } from "@/app/app/workspace-studio-loading";

const PdfTemplateStudio = dynamic(
  () => import("./pdf-template-studio").then((module) => module.PdfTemplateStudio),
  {
    ssr: false,
    loading: () => <WorkspaceStudioLoading title="Chargement du Studio PDF" description="Préparation du concepteur de modèles et de ses outils…" />,
  },
);

export function PdfTemplateStudioLoader({ organizationId, canManageTemplates }: { organizationId: string; canManageTemplates: boolean }) {
  return <PdfTemplateStudio organizationId={organizationId} canManageTemplates={canManageTemplates} />;
}
