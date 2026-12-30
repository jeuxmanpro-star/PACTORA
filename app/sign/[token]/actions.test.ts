import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createServerClient, createAdminClient, rpc, from, storageFrom, upload, remove,
} = vi.hoisted(() => ({
  createServerClient: vi.fn(), createAdminClient: vi.fn(), rpc: vi.fn(),
  from: vi.fn(), storageFrom: vi.fn(), upload: vi.fn(), remove: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: createAdminClient }));

import { delegatePublicSignatureAction, submitPublicSignatureAction } from "./actions";

const token = "s".repeat(43);
const organizationId = "11111111-1111-4111-8111-111111111111";
const envelopeId = "22222222-2222-4222-8222-222222222222";
const participantId = "33333333-3333-4333-8333-333333333333";
const expectedPath = organizationId + "/" + envelopeId + "/signatures/" + participantId + ".png";

function validPngDataUrl() {
  const bytes = Buffer.alloc(120);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes, 0);
  bytes.writeUInt32BE(400, 16);
  bytes.writeUInt32BE(120, 20);
  return "data:image/png;base64," + bytes.toString("base64");
}

function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  data.set("token", token);
  data.set("name", "Signer Test");
  data.set("consent", "I have reviewed and agree to sign this document.");
  data.set("signatureImage", validPngDataUrl());
  for (const [key, value] of Object.entries(overrides)) data.set(key, value);
  return data;
}

function query(result: unknown) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => result),
  };
  return builder;
}

describe("public drawn-signature action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    from.mockReturnValue(query({
      data: { id: participantId, envelope_id: envelopeId, organization_id: organizationId, status: "viewed" },
      error: null,
    }));
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    storageFrom.mockReturnValue({ upload, remove });
    createAdminClient.mockReturnValue({ from, rpc, storage: { from: storageFrom } });
    rpc.mockResolvedValue({ error: null });
    createServerClient.mockResolvedValue({ rpc });
  });

  it("rejects malformed tokens before contacting Supabase", async () => {
    const result = await submitPublicSignatureAction({}, form({ token: "short" }));
    expect(result.error).toContain("invalide");
    expect(createServerClient).not.toHaveBeenCalled();
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("requires a PNG drawing and rejects malformed or oversized image payloads", async () => {
    const missing = await submitPublicSignatureAction({}, form({ signatureImage: "" }));
    expect(missing.error).toContain("Dessinez");
    const malformed = await submitPublicSignatureAction({}, form({ signatureImage: "data:image/png;base64,not-valid" }));
    expect(malformed.error).toContain("invalide");
    const oversized = await submitPublicSignatureAction({}, form({
      signatureImage: "data:image/png;base64," + Buffer.alloc(270001).toString("base64"),
    }));
    expect(oversized.error).toContain("invalide");
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects PNGs with invalid dimensions before storage upload", async () => {
    const bytes = Buffer.alloc(120);
    Buffer.from("89504e470d0a1a0a", "hex").copy(bytes, 0);
    bytes.writeUInt32BE(10, 16);
    bytes.writeUInt32BE(120, 20);
    const result = await submitPublicSignatureAction({}, form({
      signatureImage: "data:image/png;base64," + bytes.toString("base64"),
    }));
    expect(result.error).toContain("dimensions");
    expect(upload).not.toHaveBeenCalled();
  });

  it("requires the signer to have opened the frozen PDF before uploading", async () => {
    from.mockReturnValue(query({
      data: { id: participantId, envelope_id: envelopeId, organization_id: organizationId, status: "pending" },
      error: null,
    }));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("consulté");
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not call the signing RPC when private storage rejects the image", async () => {
    upload.mockResolvedValue({ error: { message: "storage denied" } });
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("archivée");
    expect(upload).toHaveBeenCalledWith(expectedPath, expect.any(Buffer), {
      contentType: "image/png", upsert: false,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("removes an uploaded PNG when the atomic signing RPC rejects the signature", async () => {
    rpc.mockResolvedValue({ error: { code: "23514", message: "signing order" } });
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("précédent");
    expect(remove).toHaveBeenCalledWith([expectedPath]);
  });

  it("returns a controlled error when the admin client cannot be initialized", async () => {
    createAdminClient.mockImplementation(() => { throw new Error("missing service credentials"); });
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("indisponible");
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns a controlled error when private storage throws during upload", async () => {
    upload.mockRejectedValue(new Error("storage network failure"));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("archivée");
    expect(rpc).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("cleans up the staged PNG when the signing RPC throws", async () => {
    rpc.mockRejectedValue(new Error("database connection lost"));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("incertaine");
    expect(remove).toHaveBeenCalledWith([expectedPath]);
  });

  it("does not mask the signing error when orphan cleanup also throws", async () => {
    rpc.mockRejectedValue(new Error("database connection lost"));
    remove.mockRejectedValue(new Error("storage cleanup unavailable"));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("incertaine");
    expect(remove).toHaveBeenCalledWith([expectedPath]);
  });

  it("recognizes a committed signature when the RPC response is lost", async () => {
    from.mockReturnValueOnce(query({
      data: { id: participantId, envelope_id: envelopeId, organization_id: organizationId, status: "viewed" },
      error: null,
    })).mockReturnValueOnce(query({
      data: { status: "signed", signature_image_path: expectedPath,
        signature_image_sha256: createHash("sha256").update(Buffer.from(
          String(form().get("signatureImage")).split(",")[1], "base64",
        )).digest("hex") },
      error: null,
    }));
    rpc.mockRejectedValue(new Error("response lost after commit"));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.success).toContain("enregistrée");
    expect(remove).not.toHaveBeenCalled();
  });

  it("preserves staged evidence when the RPC outcome cannot be verified", async () => {
    from.mockReturnValueOnce(query({
      data: { id: participantId, envelope_id: envelopeId, organization_id: organizationId, status: "viewed" },
      error: null,
    })).mockReturnValueOnce(query({ data: null, error: { message: "database unavailable" } }));
    rpc.mockRejectedValue(new Error("response lost"));
    const result = await submitPublicSignatureAction({}, form());
    expect(result.error).toContain("incertaine");
    expect(remove).not.toHaveBeenCalled();
  });

  it("uploads private PNG evidence and submits the matching SHA-256 digest", async () => {
    const data = form();
    const encoded = String(data.get("signatureImage")).split(",")[1];
    const bytes = Buffer.from(encoded, "base64");
    const result = await submitPublicSignatureAction({}, data);
    expect(result.success).toContain("SHA-256");
    expect(upload).toHaveBeenCalledWith(expectedPath, expect.any(Buffer), {
      contentType: "image/png", upsert: false,
    });
    expect(createServerClient).not.toHaveBeenCalled();
    expect(createAdminClient).toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("record_public_signature_with_image", expect.objectContaining({
      provided_token: token,
      provided_name: "Signer Test",
      provided_signature_image_path: expectedPath,
      provided_signature_image_sha256: createHash("sha256").update(bytes).digest("hex"),
      provided_location_consent: null,
      provided_latitude: null,
      provided_longitude: null,
      provided_accuracy_meters: null,
      provided_captured_at: null,
    }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("never attaches optional location data unless the signer explicitly opts in", async () => {
    const result = await submitPublicSignatureAction({}, form({
      locationLatitude: "12.3",
      locationLongitude: "-1.5",
      locationAccuracy: "8",
      locationCapturedAt: "2026-12-27T20:00:00.000Z",
    }));
    expect(result.success).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("record_public_signature_with_image", expect.objectContaining({
      provided_location_consent: null,
      provided_latitude: null,
      provided_longitude: null,
      provided_accuracy_meters: null,
      provided_captured_at: null,
    }));
  });

  it("recovers a committed delegation link when the RPC response is lost", async () => {
    const data = new FormData();
    data.set("token", token);
    data.set("delegateName", "Delegate Test");
    data.set("delegateEmail", "delegate@example.com");
    data.set("reason", "The original signer is unavailable.");
    data.set("delegateConsent", "on");
    rpc.mockRejectedValue(new Error("response lost after commit"));
    from.mockReturnValue(query({
      data: { id: participantId, status: "pending", email: "delegate@example.com" },
      error: null,
    }));
    const result = await delegatePublicSignatureAction({}, data);
    expect(result.success).toContain("délégation est enregistrée");
    expect(result.delegateLink).toMatch(/^\/sign\/[A-Za-z0-9_-]{43}$/);
    expect(remove).not.toHaveBeenCalled();
  });

  it("does not expose a delegation link when the commit outcome cannot be verified", async () => {
    const data = new FormData();
    data.set("token", token);
    data.set("delegateName", "Delegate Test");
    data.set("delegateEmail", "delegate@example.com");
    data.set("reason", "The original signer is unavailable.");
    data.set("delegateConsent", "on");
    rpc.mockRejectedValue(new Error("response lost"));
    from.mockReturnValue(query({ data: null, error: { message: "database unavailable" } }));
    const result = await delegatePublicSignatureAction({}, data);
    expect(result.error).toContain("incertaine");
    expect(result.delegateLink).toBeUndefined();
  });
});
