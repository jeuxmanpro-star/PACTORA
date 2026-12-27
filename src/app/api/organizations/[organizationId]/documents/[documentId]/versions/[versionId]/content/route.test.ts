import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const { createClient, getUser, from, storageFrom, download } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), storageFrom: vi.fn(), download: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
import { GET } from "./route";

const ids = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  documentId: "22222222-2222-4222-8222-222222222222",
  versionId: "33333333-3333-4333-8333-333333333333",
};
const docxBytes = new TextEncoder().encode("PK\u0003\u0004[Content_Types].xml word/document.xml");
const digest = createHash("sha256").update(docxBytes).digest("hex");

function query(result: unknown) {
  const builder = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() };
  builder.select.mockReturnValue(builder);
  builder.eq.mockReturnValue(builder);
  builder.maybeSingle.mockResolvedValue(result);
  return builder;
}
function setup(overrides: { membership?: unknown; document?: unknown; version?: unknown } = {}) {
  const records: Record<string, unknown> = {
    organization_memberships: overrides.membership ?? { data: { status: "active" }, error: null },
    documents: overrides.document ?? { data: { id: ids.documentId, status: "active", archived_at: null }, error: null },
    document_versions: overrides.version ?? { data: {
      storage_path: "org/doc/version/file.docx",
      original_filename: "rapport.docx",
      mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      byte_size: docxBytes.byteLength,
      checksum_sha256: digest,
    }, error: null },
  };
  from.mockImplementation((table: string) => query(records[table]));
  download.mockResolvedValue({ data: new Blob([Buffer.from(docxBytes)]), error: null });
  storageFrom.mockReturnValue({ download });
  createClient.mockResolvedValue({
    auth: { getUser },
    from,
    storage: { from: storageFrom },
  });
}

describe("authenticated DOCX content endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    setup();
  });

  it("streams a private DOCX only after membership, document, version and checksum checks", async () => {
    const response = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-disposition")).toContain("rapport.docx");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(docxBytes);
    expect(download).toHaveBeenCalledWith("org/doc/version/file.docx");
  });

  it("rejects unauthenticated requests before reading records", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it("rejects suspended members", async () => {
    setup({ membership: { data: { status: "suspended" }, error: null } });
    const response = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(response.status).toBe(403);
    expect(download).not.toHaveBeenCalled();
  });

  it("rejects archived documents and versions that are not DOCX", async () => {
    setup({ document: { data: { id: ids.documentId, status: "archived", archived_at: "2026-12-01" }, error: null } });
    const archived = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(archived.status).toBe(404);
    expect(download).not.toHaveBeenCalled();

    setup({ version: { data: {
      storage_path: "private/file.pdf", original_filename: "file.pdf",
      mime_type: "application/pdf", byte_size: 123, checksum_sha256: null,
    }, error: null } });
    const unsupported = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(unsupported.status).toBe(415);
    expect(download).not.toHaveBeenCalled();
  });

  it("rejects tampered bytes and unexpected sizes", async () => {
    download.mockResolvedValue({ data: new Blob([Buffer.alloc(docxBytes.length, 0)]), error: null });
    const response = await GET(new Request("https://pactora.test/content"), { params: Promise.resolve(ids) });
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain("org/doc/version");
  });
});
