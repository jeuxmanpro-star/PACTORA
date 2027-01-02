import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
const normalized = route.replace(/\r\n/g, "\n");

describe("webhook worker response security", () => {
  it("marks every worker response as private and non-cacheable", () => {
    const helper = normalized.match(/function privateJson[\s\S]*?\n}\n/);
    expect(helper?.[0]).toContain('"Cache-Control": "no-store"');
    expect(helper?.[0]).toContain('"X-Content-Type-Options": "nosniff"');
    const handler = normalized.replace(helper?.[0] ?? "", "");
    expect(handler).not.toMatch(/NextResponse\.json/);
    expect((normalized.match(/return privateJson\(/g) ?? []).length).toBeGreaterThanOrEqual(6);
  });

  it("rejects missing admin configuration before constructing the privileged client", () => {
    const configurationGuard = route.indexOf("if (!isSupabaseAdminConfigured())");
    const clientCreation = route.indexOf("const admin = createSupabaseAdminClient()");
    expect(configurationGuard).toBeGreaterThan(-1);
    expect(clientCreation).toBeGreaterThan(configurationGuard);
    expect(route.slice(configurationGuard, clientCreation)).toContain("privateJson(");
  });
});
