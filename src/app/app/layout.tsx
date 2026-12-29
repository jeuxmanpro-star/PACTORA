import type { ReactNode } from "react";

// Workspace-only visual layers stay out of public/auth route bundles.
import "../workspace-experience.css";
import "../workspace-visual-refresh.css";
import "../workspace-dashboard-finish.css";

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
