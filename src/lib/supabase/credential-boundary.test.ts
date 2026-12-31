import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const adminClient = readFileSync(new URL("./admin.ts", import.meta.url), "utf8");
const browserClient = readFileSync(new URL("./browser.ts", import.meta.url), "utf8");
const serverClient = readFileSync(new URL("./server.ts", import.meta.url), "utf8");

describe("Supabase privileged credential boundary", () => {
  it("marks the admin client as server-only before creating a privileged client", () => {
    expect(adminClient.startsWith('import "server-only";')).toBe(true);
    expect(adminClient).toContain("SUPABASE_SECRET_KEY");
    expect(adminClient).toContain("SUPABASE_SERVICE_ROLE_KEY");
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
