// Workspace-only visual layers are scoped to authenticated /app routes.
import "./workspace-visual-refresh.css";
import "./workspace-experience.css";
import "./workspace-dashboard-finish.css";
import type { ReactNode } from "react";

export default function WorkspaceLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
