import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const exchange = vi.fn();
vi.mock("../../../lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}));
import { GET } from "./route";

describe("authentication callback", () => {
  beforeEach(() => { exchange.mockReset(); exchange.mockResolvedValue({ error: null }); });
  function request(next: string, code = "valid") {
    const url = new URL("https://pactora.test/auth/callback");
    url.searchParams.set("code", code);
    url.searchParams.set("next", next);
    return new NextRequest(url);
  }
  it.each(["/\n/evil.test", "/\r/evil.test", "/\t/evil.test", "//evil.test", "/\\evil.test"])("does not redirect outside the application for %j", async next => {
    const response = await GET(request(next));
    expect(response.headers.get("location")).toBe("https://pactora.test/app");
    expect(exchange).toHaveBeenCalledWith("valid");
  });
  it("preserves a valid internal destination", async () => {
    const response = await GET(request("/app/team?tab=members"));
    expect(response.headers.get("location")).toBe("https://pactora.test/app/team?tab=members");
  });
  it("does not redirect to next when the exchange fails", async () => {
    exchange.mockResolvedValue({ error: new Error("invalid code") });
    const response = await GET(request("/app/team"));
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/sign-in?error=confirmation");
  });
  it("does not exchange a missing code", async () => {
    const response = await GET(new NextRequest("https://pactora.test/auth/callback?next=/app"));
    expect(exchange).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/sign-in?error=confirmation");
  });
});
