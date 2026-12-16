import { beforeEach, describe, expect, it, vi } from "vitest";
const { client, getUser, from, storageFrom, upload, revalidate } = vi.hoisted(() => ({ client: vi.fn(), getUser: vi.fn(), from: vi.fn(), storageFrom: vi.fn(), upload: vi.fn(), revalidate: vi.fn() }));
vi.mock("../../../../lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
import { uploadDocumentAction } from "./actions";

const org = "11111111-1111-4111-8111-111111111111";
const doc = "22222222-2222-4222-8222-222222222222";
function builder(result: unknown) {
  const q = { select: vi.fn(), eq: vi.fn(), insert: vi.fn(), update: vi.fn(), single: vi.fn(), maybeSingle: vi.fn() };
  for (const k of ["select", "eq", "insert", "update"] as const) q[k].mockReturnValue(q);
  q.single.mockResolvedValue(result); q.maybeSingle.mockResolvedValue(result);
  return q;
}
function input(file = new File(["%PDF-1.7\nhello"], "test.pdf", { type: "application/pdf" })) {
  const data = new FormData(); data.set("organizationId", org); data.set("title", "Test"); data.set("documentType", "other"); data.set("file", file); return data;
}
describe("private upload action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    from.mockImplementation((table: string) => table === "organization_memberships" ? builder({ data: { role: "member", status: "active" }, error: null }) : table === "documents" ? builder({ data: { id: doc }, error: null }) : builder({ error: null }));
    upload.mockResolvedValue({ error: null }); storageFrom.mockReturnValue({ upload });
    client.mockResolvedValue({ auth: { getUser }, from, storage: { from: storageFrom } });
  });
  it("rejects a missing session before reading or uploading private bytes", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const file = new File(["%PDF-1.7"], "test.pdf", { type: "application/pdf" });
    const read = vi.spyOn(file, "arrayBuffer");
    expect((await uploadDocumentAction({}, input(file))).error).toContain("Session");
    expect(read).not.toHaveBeenCalled(); expect(from).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
  });
  it("denies viewer or suspended roles before reading file bytes", async () => {
    from.mockReturnValue(builder({ data: { role: "viewer", status: "active" }, error: null }));
    const file = new File(["%PDF-1.7"], "test.pdf", { type: "application/pdf" }); const read = vi.spyOn(file, "arrayBuffer");
    expect((await uploadDocumentAction({}, input(file))).error).toBeTruthy(); expect(read).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled();
  });
  it("returns a useful configuration error without exposing secrets", async () => {
    client.mockRejectedValue(new Error("private-service-key"));
    const result = await uploadDocumentAction({}, input()); expect(result.error).toBeTruthy(); expect(result.error).not.toContain("private-service-key");
  });
  it("does not claim archival succeeded if the rollback update fails", async () => {
    upload.mockResolvedValue({ error: { message: "storage error" } });
    from.mockImplementation((table: string) => table === "organization_memberships" ? builder({ data: { role: "member", status: "active" }, error: null }) : builder({ data: null, error: { message: "update failed" } }));
    // Separate creation from rollback.
    const created = builder({ data: { id: doc }, error: null }); const failed = builder({ data: null, error: { message: "update failed" } });
    let docs = 0; from.mockImplementation((table: string) => table === "organization_memberships" ? builder({ data: { role: "member", status: "active" }, error: null }) : table === "documents" ? (++docs === 1 ? created : failed) : builder({ error: null }));
    const result = await uploadDocumentAction({}, input()); expect(result.error).toMatch(/incomplet/i); expect(result.error).not.toMatch(/a été archivé/i);
  });
});
