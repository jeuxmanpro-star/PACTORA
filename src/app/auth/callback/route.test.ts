import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const exchange = vi.fn();
const verifyOtp = vi.fn();
vi.mock("../../../lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({ auth: { exchangeCodeForSession: exchange, verifyOtp } }),
}));
import { GET } from "./route";

describe("authentication callback", () => {
  beforeEach(() => {
    exchange.mockReset(); exchange.mockResolvedValue({ error: null });
    verifyOtp.mockReset(); verifyOtp.mockResolvedValue({ error: null });
  });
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
  it("opens the password form after a valid recovery code", async () => {
    const response = await GET(request("/auth/update-password"));
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/update-password");
  });
  it("sends a failed recovery code back to the reset request form", async () => {
    exchange.mockResolvedValue({ error: new Error("expired") });
    const response = await GET(request("/auth/update-password"));
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/forgot-password?error=link");
  });
  it("verifies a recovery token hash and ignores any other destination", async () => {
    const response = await GET(new NextRequest("https://pactora.test/auth/callback?token_hash=hash&type=recovery&next=/app/team"));
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "hash", type: "recovery" });
    expect(exchange).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/update-password");
  });
  it("sends an expired recovery token hash back to the reset request form", async () => {
    verifyOtp.mockResolvedValue({ error: new Error("expired") });
    const response = await GET(new NextRequest("https://pactora.test/auth/callback?token_hash=hash&type=recovery"));
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/forgot-password?error=link");
  });
  it("rejects a token hash with an unknown type without calling the provider", async () => {
    const response = await GET(new NextRequest("https://pactora.test/auth/callback?token_hash=hash&type=sms"));
    expect(verifyOtp).not.toHaveBeenCalled();
    expect(response.headers.get("location")).toBe("https://pactora.test/auth/sign-in?error=confirmation");
  });
});
