import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../../../.github/workflows/ci.yml", import.meta.url), "utf8");

describe("CI quality-run queue contract", () => {
  it("keeps in-progress runs alive and queues pending validations instead of replacing them", () => {
    expect(workflow).toContain("group: ci-");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toMatch(/concurrency:[\s\S]*?queue: max/);
  });

  it("keeps a bounded GitHub-supported queue rather than disabling concurrency control", () => {
    expect(workflow).toContain("queue: max");
    expect(workflow).not.toContain("cancel-in-progress: true");
  });
});
