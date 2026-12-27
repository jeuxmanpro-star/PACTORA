import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, getUser, from, rpc } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
import { GET, POST } from "./route";

const organizationId = "11111111-1111-4111-8111-111111111111";
const versionId = "33333333-3333-4333-8333-333333333333";

function query(result: unknown) {
  const builder = {
    select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(),
    single: vi.fn().mockResolvedValue(result),
    maybeSingle: vi.fn().mockResolvedValue(result),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  builder.select.mockReturnValue(builder);
  builder.eq.mockReturnValue(builder);
  builder.order.mockReturnValue(builder);
  builder.limit.mockReturnValue(builder);
  return builder;
}
function setup(role = "owner", userId = "user") {
  getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  from.mockImplementation((table: string) => {
    if (table === "organization_memberships") return query({ data: { status: "active", role }, error: null });
    if (table === "organization_document_template_versions") return query({ data: [{ id: versionId, version: 2 }], error: null });
    return query({ data: { category: "invoice", template_id: "custom-pdfme", template_name: "Restored", custom_template: { schemas: [[]] } }, error: null });
  });
  rpc.mockResolvedValue({ data: null, error: null });
  createClient.mockResolvedValue({ auth: { getUser }, from, rpc });
}
const params = { params: Promise.resolve({ organizationId }) };

describe("document template history API", () => {
  beforeEach(() => { vi.clearAllMocks(); setup(); });

  it("returns only the selected category history to an active member", async () => {
    const response = await GET(new Request(\`https://pactora.test/api?history=invoice\`), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ versions: [{ id: versionId, version: 2 }] });
    expect(from).toHaveBeenCalledWith("organization_document_template_versions");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("rejects an invalid history category", async () => {
    const response = await GET(new Request("https://pactora.test/api?history=unknown"), params);
    expect(response.status).toBe(400);
    expect(from).toHaveBeenCalledTimes(1);
  });

  it("requires an authenticated active member before reading history", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await GET(new Request("https://pactora.test/api?history=invoice"), params);
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects restore requests from ordinary members", async () => {
    setup("member");
    const response = await POST(new Request("https://pactora.test/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", category: "invoice", versionId }),
    }), params);
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("restores an exact version through the authorization-checked database RPC", async () => {
    const response = await POST(new Request("https://pactora.test/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", category: "invoice", versionId }),
    }), params);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("restore_organization_document_template_version", {
      p_organization_id: organizationId, p_category: "invoice", p_version_id: versionId,
    });
    expect(await response.json()).toMatchObject({ template: { category: "invoice", template_name: "Restored" } });
  });

  it("does not call the database RPC for malformed version identifiers", async () => {
    const response = await POST(new Request("https://pactora.test/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", category: "invoice", versionId: "not-a-uuid" }),
    }), params);
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps a database permission denial to HTTP 403", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    const response = await POST(new Request("https://pactora.test/api", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore", category: "invoice", versionId }),
    }), params);
    expect(response.status).toBe(403);
  });
});
