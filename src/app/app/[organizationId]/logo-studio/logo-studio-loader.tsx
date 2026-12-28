"use client";

import dynamic from "next/dynamic";
import { WorkspaceStudioLoading } from "@/app/app/workspace-studio-loading";

const LogoStudio = dynamic(
  () => import("./logo-studio").then((module) => module.LogoStudio),
  {
    ssr: false,
    loading: () => <WorkspaceStudioLoading title="Chargement du Studio de logos" description="Préparation de l’espace de création vectorielle…" />,
  },
);

export function LogoStudioLoader({ initialName, organizationId }: { initialName: string; organizationId: string }) {
  return <LogoStudio initialName={initialName} organizationId={organizationId} />;
}
