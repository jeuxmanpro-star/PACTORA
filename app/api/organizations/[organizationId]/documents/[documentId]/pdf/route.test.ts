import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const { createClient, getUser, from, download } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), download: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));

import { GET } from "./route";

const organizationId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const generationId = "33333333-3333-4333-8333-333333333333";
const pdfBytes = Buffer.from("%PDF-1.7\nPACTORA archive test\n%%EOF");
const sha256 = createHash("sha256").update(pdfBytes).digest("hex");

function query(table: string) {
  const result = table === "organization_memberships"
    ? { data: { status: "active" }, error: null }
    : table === "sales_documents"
      ? { data: { id: documentId, organization_id: organizationId }, error: null }
      : table === "organization_generated_documents"
        ? { data: [{
            id: generationId, document_number: "FAC-001", template_category: "invoice",
            template_id: "professional", template_updated_at: null,
            filename: "FAC-001.pdf", size_bytes: pdfBytes.byteLength, sha256,
            created_at: "2026-12-27T10:00:00.000Z", generated_by: "owner",
            storage_path: `${organizationId}/${documentId}/${generationId}.pdf`,
          }], error: null }
        : { data: null, error: null };
  const builder = {
    select: vi.fn(), eq: vi.fn(), order: vi.fn(), limit: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue(table === "organization_generated_documents" ? { data: Array.isArray(result.data) ? result.data[0] : result.data, error: null } : result),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  builder.select.mockReturnValue(builder);
  builder.eq.mockReturnValue(builder);
  builder.order.mockReturnValue(builder);
  builder.limit.mockReturnValue(builder);
  return builder;
}

function setup() {
  getUser.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  from.mockImplementation((table: string) => query(table));
  download.mockResolvedValue({ data: new Blob([pdfBytes], { type: "application/pdf" }), error: null });
  createClient.mockResolvedValue({
    auth: { getUser },
    from,
    storage: { from: vi.fn(() => ({ download })) },
  });
}

const params = { params: Promise.resolve({ organizationId, documentId }) };

describe("generated PDF archive API", () => {
  beforeEach(() => { vi.clearAllMocks(); setup(); });

  it("returns only the selected document's generation history", async () => {
    const response = await GET(new Request("https://pactora.test/pdf?history=1"), params);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      generations: [{ id: generationId, filename: "FAC-001.pdf", sha256 }],
    });
    expect(from).toHaveBeenCalledWith("organization_generated_documents");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("downloads an archived PDF only after its SHA-256 and byte size match", async () => {
    const response = await GET(new Request(`https://pactora.test/pdf?generationId=${generationId}`), params);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-pactora-sha256")).toBe(sha256);
    expect(Buffer.from(await response.arrayBuffer()).equals(pdfBytes)).toBe(true);
  });

  it("refuses to serve an archived PDF whose content has changed", async () => {
    download.mockResolvedValue({ data: new Blob(["tampered"], { type: "application/pdf" }), error: null });
    const response = await GET(new Request(`https://pactora.test/pdf?generationId=${generationId}`), params);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("intégrité") });
  });

  it("does not expose a malformed generation identifier", async () => {
    const response = await GET(new Request("https://pactora.test/pdf?generationId=invalid"), params);
    expect(response.status).toBe(404);
    expect(download).not.toHaveBeenCalled();
  });

  it("requires an authenticated organization member", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await GET(new Request("https://pactora.test/pdf?history=1"), params);
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });
});
