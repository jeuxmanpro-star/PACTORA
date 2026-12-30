"use client";

import { usePactoraMotion } from "@/components/motion";

type MotionPreference = "system" | "full" | "reduced";

export function WorkspaceMotionSwitch() {
  const { preference, setPreference } = usePactoraMotion();

  return (
    <label className="workspace-motion-switch" title="Préférence des animations">
      <span aria-hidden="true">◌</span>
      <select
        aria-label="Préférence des animations"
        value={preference}
        onChange={(event) => setPreference(event.target.value as MotionPreference)}
      >
        <option value="system">Auto</option>
        <option value="reduced">Réduites</option>
        <option value="full">Activées</option>
      </select>
    </label>
  );
}
