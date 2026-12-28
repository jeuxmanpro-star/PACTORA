import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("PACTORA recovery experience", () => {
  it("provides a retry and a safe return path for the base workspace", () => {
    const source = read("./error.tsx");
    expect(source).toContain('className="workspace-route-error"');
    expect(source).toContain("onClick={reset}");
    expect(source).toContain('href="/app"');
    expect(source).toContain('aria-live="assertive"');
  });

  it("keeps the global recovery screen on the canonical identity", () => {
    const source = read("../global-error.tsx");
    expect(source).toContain('className="pactora-global-error"');
    expect(source).toContain("onClick={reset}");
    expect(source).not.toContain("#673de6");
    expect(source).not.toContain("#1747b9");
  });

  it("retains organization-level recovery and a user-visible error reference", () => {
    const source = read("./[organizationId]/error.tsx");
    expect(source).toContain("onClick={() => reset()}");
    expect(source).toContain("error.digest");
    expect(source).toContain('href="/app"');
  });
});
