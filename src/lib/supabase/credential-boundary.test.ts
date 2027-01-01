import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getSupabaseAdminKey } from "./admin-credentials";

const adminClient = readFileSync(new URL("./admin.ts", import.meta.url), "utf8");
const browserClient = readFileSync(new URL("./browser.ts", import.meta.url), "utf8");
const serverClient = readFileSync(new URL("./server.ts", import.meta.url), "utf8");

describe("Supabase privileged credential boundary", () => {
  it("marks the admin client as server-only and passes only explicit server credentials", () => {
    expect(adminClient.startsWith('import "server-only";')).toBe(true);
    expect(adminClient).toContain("getSupabaseAdminKey({");
    expect(adminClient).toContain("SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY");
    expect(adminClient).toContain("SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY");
    expect(adminClient).not.toContain("getSupabaseAdminKey(process.env)");
    expect(adminClient).not.toContain("NEXT_PUBLIC_SUPABASE_SECRET_KEY");
    expect(adminClient).not.toContain("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY");
  });

  it("prefers the modern secret key and trims credentials before use", () => {
    expect(getSupabaseAdminKey({
      SUPABASE_SECRET_KEY: " modern-secret ",
      SUPABASE_SERVICE_ROLE_KEY: "legacy-service-role",
    })).toBe("modern-secret");
    expect(getSupabaseAdminKey({ SUPABASE_SERVICE_ROLE_KEY: " legacy-service-role " })).toBe("legacy-service-role");
  });

  it("rejects blank credentials and falls back when the modern key is blank", () => {
    expect(getSupabaseAdminKey({})).toBeUndefined();
    expect(getSupabaseAdminKey({ SUPABASE_SECRET_KEY: "   ", SUPABASE_SERVICE_ROLE_KEY: "" })).toBeUndefined();
    expect(getSupabaseAdminKey({
      SUPABASE_SECRET_KEY: " ",
      SUPABASE_SERVICE_ROLE_KEY: " legacy-service-role ",
    })).toBe("legacy-service-role");
  });

  it("keeps browser client configuration restricted to public URL and anonymous key", () => {
    expect(browserClient).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(browserClient).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(browserClient).not.toContain("SUPABASE_SECRET_KEY");
    expect(browserClient).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(browserClient).not.toContain("createClient(");
  });

  it("keeps request-scoped server sessions on the anonymous key and user cookies", () => {
    expect(serverClient).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    expect(serverClient).toContain("cookieStore.getAll()");
    expect(serverClient).not.toContain("SUPABASE_SECRET_KEY");
    expect(serverClient).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});
