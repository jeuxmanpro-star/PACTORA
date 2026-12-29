import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");

describe("CI quality-run concurrency contract", () => {
  it("never cancels an active quality run when a newer commit is pushed", () => {
    expect(workflow).toContain("group: ci-");
    expect(workflow).toContain("cancel-in-progress: false");
  });

  it("keeps only the newest pending run so stale commits do not delay validation of current main", () => {
    expect(workflow).not.toContain("queue: max");
    expect(workflow).not.toContain("cancel-in-progress: true");
  });
});
