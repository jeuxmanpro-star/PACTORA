import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync(new URL("./motion-switch.tsx", import.meta.url), "utf8");
const shell = readFileSync(new URL("./workspace-shell.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./workspace-motion-switch.css", import.meta.url), "utf8");
const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const publicLayout = readFileSync(new URL("../layout.tsx", import.meta.url), "utf8");

describe("workspace motion preference control", () => {
  it("exposes system, reduced and full motion preferences to every workspace user", () => {
    expect(component).toContain("usePactoraMotion");
    expect(component).toContain('value="system"');
    expect(component).toContain('value="reduced"');
    expect(component).toContain('value="full"');
    expect(component).toContain("setPreference(event.target.value");
    expect(shell).toContain("<WorkspaceMotionSwitch />");
  });

  it("keeps the control keyboard-visible and legible in light and dark themes", () => {
    expect(component).toContain('aria-label="Préférence des animations"');
    expect(styles).toContain(".workspace-motion-switch:focus-within");
    expect(styles).toContain('html[data-theme="dark"] .workspace-motion-switch');
    expect(styles).toContain("@media (forced-colors: active)");
  });

  it("loads the compact control styles only with the authenticated workspace", () => {
    expect(layout).toContain('./workspace-motion-switch.css');
    expect(publicLayout).not.toContain("workspace-motion-switch.css");
  });
});
