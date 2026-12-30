import type { ReactNode } from "react";

// Workspace-only visual layers stay out of public/auth route bundles.
// Keep the cascade here so public and authentication pages do not download dashboard CSS.
import "../workspace-experience.css";
import "../workspace-visual-refresh.css";
import "../workspace-dashboard-finish.css";
import "../workspace-brand-final.css";
import "../workspace-dashboard-premium.css";
import "../workspace-interaction-polish.css";
import "./workspace-motion-switch.css";

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return children;
}
