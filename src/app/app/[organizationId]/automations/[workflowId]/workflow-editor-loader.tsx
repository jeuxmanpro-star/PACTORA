"use client";

import dynamic from "next/dynamic";

const WorkflowEditorCanvas = dynamic(
  () => import("./workflow-editor-canvas").then((module) => module.WorkflowEditorCanvas),
  { ssr: false, loading: () => <div className="workspace-empty">Chargement de l’éditeur de scénarios…</div> },
);

export function WorkflowEditorLoader(props: { organizationId: string; workflowId: string; workflowName: string }) {
  return <WorkflowEditorCanvas {...props} />;
}
