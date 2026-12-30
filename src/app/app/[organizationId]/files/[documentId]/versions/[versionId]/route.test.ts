import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { createClient, getUser, from, storageFrom, signedUrl } = vi.hoisted(() => ({ createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), storageFrom: vi.fn(), signedUrl: vi.fn() }));
vi.mock("../../../../../../../lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
import { GET } from "./route";

const ids = { organizationId: "11111111-1111-4111-8111-111111111111", documentId: "22222222-2222-4222-8222-222222222222", versionId: "33333333-3333-4333-8333-333333333333" };
const request = new NextRequest("https://pactora.test/private-download");
function query(result: unknown) {
  const builder = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  builder.select.mockReturnValue(builder); builder.eq.mockReturnValue(builder); builder.maybeSingle.mockResolvedValue(result);
  return builder;
}
function assertPrivate(response: Response) {
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
}
describe("private document download", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    from.mockImplementation((table: string) => table === "documents" ? query({ data: { status: "active", archived_at: null }, error: null }) : query({ data: { storage_path: "private/path", original_filename: "file.pdf" }, error: null }));
    signedUrl.mockResolvedValue({ data: { signedUrl: "https://storage.example.test/signed" }, error: null });
    storageFrom.mockReturnValue({ createSignedUrl: signedUrl });
    createClient.mockResolvedValue({ auth: { getUser }, from, storage: { from: storageFrom } });
  });
  it("redirects to a short-lived download and never caches the bearer URL", async () => {
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(307); expect(res.headers.get("location")).toBe("https://storage.example.test/signed");
    expect(signedUrl).toHaveBeenCalledWith("private/path", 60, { download: "file.pdf" }); assertPrivate(res);
  });
  it("rejects malformed paths before touching storage", async () => {
    const res = await GET(request, { params: Promise.resolve({ ...ids, versionId: "not-a-uuid" }) });
    expect(res.status).toBe(404); expect(storageFrom).not.toHaveBeenCalled(); assertPrivate(res);
  });
  it("requires an authenticated user", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(401); expect(from).not.toHaveBeenCalled(); assertPrivate(res);
  });
  it("denies archived or inaccessible documents before signing", async () => {
    from.mockReturnValue(query({ data: { status: "archived", archived_at: "2026-01-01" }, error: null }));
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(404); expect(storageFrom).not.toHaveBeenCalled(); assertPrivate(res);
  });
  it("does not sign a missing or inaccessible version", async () => {
    from.mockImplementation((table: string) => table === "documents" ? query({ data: { status: "active", archived_at: null }, error: null }) : query({ data: null, error: null }));
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(404); expect(storageFrom).not.toHaveBeenCalled(); assertPrivate(res);
  });
  it("handles storage failures without disclosing their details", async () => {
    signedUrl.mockRejectedValue(new Error("secret-storage-path"));
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(503); expect(await res.text()).not.toContain("secret-storage-path"); assertPrivate(res);
  });
  it("handles missing auth configuration without caching the error", async () => {
    createClient.mockRejectedValue(new Error("secret"));
    const res = await GET(request, { params: Promise.resolve(ids) });
    expect(res.status).toBe(503); expect(await res.text()).not.toContain("secret"); assertPrivate(res);
  });
});
