import { beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, getUser, from, revalidate, query } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), from: vi.fn(), revalidate: vi.fn(),
  query: { update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() },
}));
vi.mock("../../../../../lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
import { editDocumentAction } from "./edit-action";

const organizationId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
function form() {
  const data = new FormData();
  data.set("organizationId", organizationId); data.set("documentId", documentId);
  data.set("title", "  Nouveau titre  "); data.set("documentType", "contract"); data.set("description", "  Note privée  ");
  return data;
}
describe("edit private document metadata", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    for (const fn of [query.update, query.eq, query.is, query.select]) fn.mockReturnValue(query);
    query.maybeSingle.mockResolvedValue({ data: { id: documentId }, error: null });
    from.mockReturnValue(query);
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    createClient.mockResolvedValue({ auth: { getUser }, from });
  });
  it("updates only active, tenant-scoped metadata and refreshes both views", async () => {
    expect(await editDocumentAction({}, form())).toEqual({ success: "Informations enregistrées." });
    expect(from).toHaveBeenCalledWith("documents");
    expect(query.update).toHaveBeenCalledWith({ title: "Nouveau titre", document_type: "contract", description: "Note privée" });
    expect(query.eq).toHaveBeenCalledWith("organization_id", organizationId);
    expect(query.eq).toHaveBeenCalledWith("id", documentId);
    expect(query.eq).toHaveBeenCalledWith("status", "active");
    expect(query.is).toHaveBeenCalledWith("archived_at", null);
    expect(revalidate).toHaveBeenCalledWith(`/app/${organizationId}/files`);
    expect(revalidate).toHaveBeenCalledWith(`/app/${organizationId}/files/${documentId}`);
  });
  it("clears a blank description", async () => {
    const data = form(); data.set("description", "   "); await editDocumentAction({}, data);
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ description: null }));
  });
  it.each([["organizationId", "bad"], ["documentId", "bad"], ["title", "   "], ["documentType", "unrecognized"], ["description", "a".repeat(2001)]])("rejects invalid %s before accessing the database", async (key, value) => {
    const data = form(); data.set(key, value); expect((await editDocumentAction({}, data)).error).toBeTruthy(); expect(createClient).not.toHaveBeenCalled();
  });
  it("requires a valid session", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await editDocumentAction({}, form())).error).toContain("Session"); expect(from).not.toHaveBeenCalled();
  });
  it.each([{ data: null, error: null }, { data: null, error: { message: "private details" } }])("does not claim success when RLS denies or the update fails", async result => {
    query.maybeSingle.mockResolvedValue(result); const response = await editDocumentAction({}, form());
    expect(response.error).toBeTruthy(); expect(response.error).not.toContain("private details"); expect(revalidate).not.toHaveBeenCalled();
  });
  it("does not reveal infrastructure errors", async () => {
    createClient.mockRejectedValue(new Error("secret")); const response = await editDocumentAction({}, form());
    expect(response.error).toBeTruthy(); expect(response.error).not.toContain("secret");
  });
});
