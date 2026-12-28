"use client";

import dynamic from "next/dynamic";
import { WorkspaceStudioLoading } from "@/app/app/workspace-studio-loading";

const SlipStudio = dynamic(
  () => import("./slip-studio").then((module) => module.SlipStudio),
  {
    ssr: false,
    loading: () => <WorkspaceStudioLoading title="Chargement du Studio de reçus" description="Préparation des outils de composition, de mise en page et d’impression…" />,
  },
);

export function SlipStudioLoader(props: {
  organizationId: string;
  userId: string;
  organizationName: string;
  canSave: boolean;
  canManage: boolean;
}) {
  return <SlipStudio {...props} />;
}
