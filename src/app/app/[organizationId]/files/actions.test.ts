import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
const { client, getUser, from, storageFrom, upload, remove, download, rpc, revalidate } = vi.hoisted(() => ({ client: vi.fn(), getUser: vi.fn(), from: vi.fn(), storageFrom: vi.fn(), upload: vi.fn(), remove: vi.fn(), download: vi.fn(), rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("../../../../lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
import { restoreDocumentVersionAction, saveDocumentVersionAction, uploadDocumentAction } from "./actions";

const org = "11111111-1111-4111-8111-111111111111";
const doc = "22222222-2222-4222-8222-222222222222";
function builder(result: unknown) {
  const q: Record<string, Mock> = { select: vi.fn(), eq: vi.fn(), insert: vi.fn(), update: vi.fn(), order: vi.fn(), limit: vi.fn(), single: vi.fn(), maybeSingle: vi.fn() };
  for (const k of ["select", "eq", "insert", "update", "order", "limit"] as const) q[k].mockReturnValue(q);
  q.single.mockResolvedValue(result); q.maybeSingle.mockResolvedValue(result);
  q.then = vi.fn((resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject));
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
    upload.mockResolvedValue({ error: null }); remove.mockResolvedValue({ error: null }); storageFrom.mockReturnValue({ upload, remove, download });
    rpc.mockResolvedValue({ data: [{ version_number: 3 }], error: null });
    client.mockResolvedValue({ auth: { getUser }, from, rpc, storage: { from: storageFrom } });
  });

  it("removes an unregistered first upload and archives its empty document", async () => {
    from.mockImplementation((table: string) => {
      if (table === "organization_memberships") return builder({ data: { role: "member", status: "active" }, error: null });
      if (table === "documents") return builder({ data: { id: doc }, error: null });
      if (table === "document_versions") return builder({ data: null, error: { message: "ledger insert failed" } });
      return builder({ error: null });
    });
    const result = await uploadDocumentAction({}, input());
    expect(result.error).toContain("fichier temporaire a été supprimé");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][0][0]).toContain(`/${doc}/`);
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
    const result = await uploadDocumentAction({}, input()); expect(result.error).toMatch(/pas pu être archivé automatiquement/i); expect(result.error).not.toMatch(/a été archivé/i);
  });
});


const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
function docxInput() {
  const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("[Content_Types].xml word/document.xml")]);
  const file = new File([bytes], "rapport.docx", { type: DOCX_MIME });
  Object.defineProperty(file, "arrayBuffer", { configurable: true, value: async () => bytes.slice().buffer as ArrayBuffer });
  const data = new FormData();
  data.set("organizationId", org);
  data.set("documentId", doc);
  data.set("expectedVersionId", "33333333-3333-4333-8333-333333333333");
  data.set("file", file);
  return { data, file };
}

describe("append immutable Word versions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    from.mockImplementation((table: string) => {
      if (table === "organization_memberships") return builder({ data: { role: "member", status: "active" }, error: null });
      if (table === "documents") return builder({ data: { id: doc, status: "active", archived_at: null }, error: null });
      if (table === "document_versions") return builder({ data: null, error: null });
      return builder({ error: null });
    });
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    storageFrom.mockReturnValue({ upload, remove });
    rpc.mockResolvedValue({ data: [{ version_number: 3 }], error: null });
    client.mockResolvedValue({ auth: { getUser }, from, rpc, storage: { from: storageFrom } });
  });

  it("uploads a new immutable DOCX version and registers its SHA-256", async () => {
    const { data } = docxInput();
    const result = await saveDocumentVersionAction({}, data);
    expect(result.error).toBeUndefined();
    expect(result.versionNumber).toBe(3);
    expect(rpc).toHaveBeenCalledWith("register_docx_document_version_atomic", expect.objectContaining({ p_expected_version_id: "33333333-3333-4333-8333-333333333333" }));
    expect(result.versionId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toContain(`/${doc}/${result.versionId}/rapport.docx`);
  });


  it("removes the unregistered upload when another editor wins the version race", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "40001", message: "stale version" } });
    const { data } = docxInput();
    const result = await saveDocumentVersionAction({}, data);
    expect(result.error).toContain("Rechargez");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0][0][0]).toContain(`/${doc}/`);
  });

  it("denies read-only members before reading or uploading bytes", async () => {
    from.mockReturnValue(builder({ data: { role: "viewer", status: "active" }, error: null }));
    const { data, file } = docxInput();
    const read = vi.spyOn(file, "arrayBuffer");
    const result = await saveDocumentVersionAction({}, data);
    expect(result.error).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects non-DOCX payloads before storage upload", async () => {
    const data = new FormData();
    data.set("organizationId", org);
    data.set("documentId", doc);
    data.set("file", new File(["%PDF-1.7"], "bad.pdf", { type: "application/pdf" }));
    const result = await saveDocumentVersionAction({}, data);
    expect(result.error).toContain("Word");
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("controlled DOCX restoration input", () => {
  it("rejects malformed organization, document and version identifiers before storage access", async () => {
    const formData = new FormData();
    formData.set("organizationId", "not-a-uuid");
    formData.set("documentId", doc);
    formData.set("sourceVersionId", "not-a-version");
    formData.set("expectedLatestVersionId", "also-invalid");
    const result = await restoreDocumentVersionAction(formData);
    expect(result.error).toContain("Informations de restauration invalides");
    expect(client).not.toHaveBeenCalled();
    expect(storageFrom).not.toHaveBeenCalled();
  });
});

describe("controlled DOCX restoration", () => {
  const sourceVersionId = "33333333-3333-4333-8333-333333333333";
  const latestVersionId = "44444444-4444-4444-8444-444444444444";
  const sourceBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("[Content_Types].xml word/document.xml")]);
  const sourceChecksum = createHash("sha256").update(sourceBytes).digest("hex");

  function restoreForm() {
    const formData = new FormData();
    formData.set("organizationId", org);
    formData.set("documentId", doc);
    formData.set("sourceVersionId", sourceVersionId);
    formData.set("expectedLatestVersionId", latestVersionId);
    return formData;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user" } }, error: null });
    let versionQuery = 0;
    from.mockImplementation((table: string) => {
      if (table === "organization_memberships") return builder({ data: { role: "member", status: "active" }, error: null });
      if (table === "documents") return builder({ data: { id: doc, status: "active", archived_at: null }, error: null });
      if (table === "document_versions") {
        versionQuery += 1;
        return versionQuery === 1
          ? builder({ data: {
              id: sourceVersionId,
              version_number: 1,
              storage_path: `${org}/${doc}/${sourceVersionId}/historique.docx`,
              original_filename: "historique.docx",
              mime_type: DOCX_MIME,
              byte_size: sourceBytes.byteLength,
              checksum_sha256: sourceChecksum,
            }, error: null })
          : builder({ data: { id: latestVersionId, version_number: 2, mime_type: DOCX_MIME }, error: null });
      }
      return builder({ error: null });
    });
    download.mockResolvedValue({ data: new Blob([sourceBytes], { type: DOCX_MIME }), error: null });
    storageFrom.mockReturnValue({ upload, remove, download });
    rpc.mockResolvedValue({ data: [{ version_number: 3 }], error: null });
    client.mockResolvedValue({ auth: { getUser }, from, rpc, storage: { from: storageFrom } });
  });

  it("copies a verified historical DOCX to a new version with source provenance", async () => {
    const result = await restoreDocumentVersionAction(restoreForm());
    expect(result.error).toBeUndefined();
    expect(result.versionNumber).toBe(3);
    expect(download).toHaveBeenCalledWith(`${org}/${doc}/${sourceVersionId}/historique.docx`);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("register_docx_document_restore_atomic", expect.objectContaining({
      p_source_version_id: sourceVersionId,
      p_expected_latest_version_id: latestVersionId,
      p_checksum_sha256: sourceChecksum,
    }));
  });

  it("does not copy a source whose bytes fail the stored SHA-256 check", async () => {
    const tampered = sourceBytes.slice();
    tampered[tampered.length - 1] ^= 0x01;
    download.mockResolvedValue({ data: new Blob([tampered], { type: DOCX_MIME }), error: null });
    const result = await restoreDocumentVersionAction(restoreForm());
    expect(result.error).toContain("intégrité SHA-256");
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects restoring the version that is already current", async () => {
    let versionQuery = 0;
    const source = {
      id: sourceVersionId,
      version_number: 2,
      storage_path: `${org}/${doc}/${sourceVersionId}/historique.docx`,
      original_filename: "historique.docx",
      mime_type: DOCX_MIME,
      byte_size: sourceBytes.byteLength,
      checksum_sha256: sourceChecksum,
    };
    from.mockImplementation((table: string) => {
      if (table === "organization_memberships") return builder({ data: { role: "member", status: "active" }, error: null });
      if (table === "documents") return builder({ data: { id: doc, status: "active", archived_at: null }, error: null });
      if (table === "document_versions") {
        versionQuery += 1;
        return versionQuery === 1
          ? builder({ data: source, error: null })
          : builder({ data: { id: sourceVersionId, version_number: 2, mime_type: DOCX_MIME }, error: null });
      }
      return builder({ error: null });
    });
    const result = await restoreDocumentVersionAction(restoreForm());
    expect(result.error).toContain("déjà la version courante");
    expect(download).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects a historical DOCX whose storage path does not match its canonical identity", async () => {
    let versionQuery = 0;
    from.mockImplementation((table: string) => {
      if (table === "organization_memberships") return builder({ data: { role: "member", status: "active" }, error: null });
      if (table === "documents") return builder({ data: { id: doc, status: "active", archived_at: null }, error: null });
      if (table === "document_versions") {
        versionQuery += 1;
        return versionQuery === 1
          ? builder({ data: {
              id: sourceVersionId,
              version_number: 1,
              storage_path: `other-org/${doc}/${sourceVersionId}/historique.docx`,
              original_filename: "historique.docx",
              mime_type: DOCX_MIME,
              byte_size: sourceBytes.byteLength,
              checksum_sha256: sourceChecksum,
            }, error: null })
          : builder({ data: { id: latestVersionId, version_number: 2, mime_type: DOCX_MIME }, error: null });
      }
      return builder({ error: null });
    });
    const result = await restoreDocumentVersionAction(restoreForm());
    expect(result.error).toContain("ne correspond pas au registre");
    expect(download).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });
});
