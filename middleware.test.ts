import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { middleware } from "./middleware";

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(),
}));

const createServerClientMock = vi.mocked(createServerClient);

describe("Supabase session middleware", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-anon-key");
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("verifies JWT claims and refreshes sessions without fetching the user record", async () => {
    const getClaims = vi.fn().mockResolvedValue({
      data: { claims: { sub: "user-123" } },
      error: null,
    });
    const getUser = vi.fn();
    createServerClientMock.mockReturnValue({
      auth: { getClaims, getUser },
    } as never);

    const request = new NextRequest("https://app.example.com/app/org-123");
    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(getClaims).toHaveBeenCalledOnce();
    expect(getUser).not.toHaveBeenCalled();
  });

  it("does not create an anonymous client when Supabase configuration is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const request = new NextRequest("https://app.example.com/app/org-123");

    const response = await middleware(request);

    expect(response.status).toBe(200);
    expect(createServerClientMock).not.toHaveBeenCalled();
  });
});
