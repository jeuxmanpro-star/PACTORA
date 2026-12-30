import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");

describe("CI latest-commit validation contract", () => {
  it("keeps active validation running when a newer commit is pushed", () => {
    expect(workflow).toContain("group: ci-");
    expect(workflow).toContain("cancel-in-progress: false");
  });

  it("does not queue stale runs ahead of the current main commit", () => {
    expect(workflow).not.toContain("queue: max");
    expect(workflow).toContain("Keep the active validation running; only obsolete pending runs are replaced.");
  });

  it("installs dependencies once and runs every validation suite in the same job", () => {
    expect(workflow.match(/run: npm install .*--legacy-peer-deps/g)).toHaveLength(1);
    expect(workflow).toContain("npm run test:db");
    expect(workflow).toContain("npm run typecheck");
    expect(workflow).toContain("npm run lint");
    expect(workflow).toContain("npm test");
    expect(workflow).toContain("npm run build");
    expect(workflow).toContain("npm run test:supabase:local");
    expect(workflow).toContain("npm run test:browser");
    expect(workflow).toContain("cache-dependency-path: package.json");
  });
});
