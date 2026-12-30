import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const component = readFileSync(new URL("./pactora-mark.tsx", import.meta.url), "utf8");
const globalStyles = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

describe("PACTORA animated brand mark", () => {
  it("connects the animated prop to the CSS animation class on the actual image", () => {
    expect(component).toContain('className={`pactora-mark pactora-mark-image ${animated ? "pactora-mark--animated" : ""}`}');
    expect(globalStyles).toContain(".pactora-mark--animated { animation: pactora-mark-arrive");
    expect(globalStyles).toContain("@keyframes pactora-mark-arrive");
  });

  it("keeps the mark motion disabled for reduced-motion users", () => {
    expect(globalStyles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(globalStyles).toContain(".pactora-mark--animated { animation: none !important; }");
  });
});
