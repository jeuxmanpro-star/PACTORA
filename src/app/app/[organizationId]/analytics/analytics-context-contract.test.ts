import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

describe("analytics tenant context reuse", () => {
  it("reuses the shared request-cached organization context from the route layout", () => {
    expect(source).toContain('getOrganizationContext(organizationId)');
    expect(source).toContain("membershipError || membership?.status !== \"active\"");
    expect(source).toContain("organizationError || !organization");
    expect(source).not.toContain("createSupabaseServerClient");
    expect(source).not.toContain("supabase.auth.getUser()");
    expect(source).not.toContain('from("organization_memberships")');
  });
});
