import { beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClient, createAdminClient, rpc, serverFrom, adminFrom, revalidatePath } = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  createAdminClient: vi.fn(),
  rpc: vi.fn(),
  serverFrom: vi.fn(),
  adminFrom: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createServerClient }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: createAdminClient }));
vi.mock("next/cache", () => ({ revalidatePath }));

import { createAndSendSignatureEnvelopeAction } from "./actions";

const organizationId = "11111111-1111-4111-8111-111111111111";
const documentId = "22222222-2222-4222-8222-222222222222";
const versionId = "33333333-3333-4333-8333-333333333333";
const envelopeId = "44444444-4444-4444-8444-444444444444";

function query(data: unknown, error: unknown = null) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => ({ data, error })),
    in: vi.fn(async () => ({ data, error })),
  };
  return builder;
}

function form() {
  const data = new FormData();
  data.set("organizationId", organizationId);
  data.set("documentId", documentId);
  data.set("versionId", versionId);
  data.set("title", "Contrat de prestation");
  data.set("message", "Merci de signer.");
  data.set("order", "parallel");
  data.set("expiresAt", new Date(Date.now() + 86400000).toISOString());
  data.set("participants", JSON.stringify([
    { name: "Alice Test", email: "alice@example.com", order: 1 },
    { name: "Bob Test", email: "bob@example.com", order: 2 },
  ]));
  return data;
}

function configureSourceDocuments() {
  serverFrom
    .mockReturnValueOnce(query({ id: documentId, status: "active" }))
    .mockReturnValueOnce(query({
      id: versionId,
      document_id: documentId,
      mime_type: "application/pdf",
      byte_size: 4096,
      checksum_sha256: "a".repeat(64),
    }));
}

describe("signature envelope creation and activation recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "https://pactora.example";
    configureSourceDocuments();
    createServerClient.mockResolvedValue({
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: "user-1" } } })) },
      from: serverFrom,
      rpc,
    });
    createAdminClient.mockReturnValue({ from: adminFrom });
    rpc.mockResolvedValue({ data: envelopeId, error: null });
  });

  it("creates and activates an envelope and returns one private link per signer", async () => {
    rpc.mockResolvedValueOnce({ data: envelopeId, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const result = await createAndSendSignatureEnvelopeAction({}, form());

    expect(result.success).toContain("Circuit activé");
    expect(result.invitationLinks).toHaveLength(2);
    expect(result.invitationLinks?.every((link) => link.startsWith("https://pactora.example/sign/"))).toBe(true);
    expect(rpc).toHaveBeenNthCalledWith(1, "create_signature_envelope", expect.objectContaining({
      target_organization_id: organizationId,
      target_document_id: documentId,
      target_version_id: versionId,
      target_signing_order: "parallel",
      target_participants: expect.arrayContaining([
        expect.objectContaining({ email: "alice@example.com", token_hash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
        expect.objectContaining({ email: "bob@example.com", token_hash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
      ]),
    }));
    expect(rpc).toHaveBeenNthCalledWith(2, "send_signature_envelope", {
      target_organization_id: organizationId,
      target_envelope_id: envelopeId,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/app/" + organizationId + "/sign");
  });

  it("recovers a committed envelope when the creation RPC response is lost", async () => {
    let tokenHashes: string[] = [];
    rpc.mockImplementationOnce(async (_name: string, args: { target_participants: Array<{ token_hash: string }> }) => {
      tokenHashes = args.target_participants.map((participant) => participant.token_hash);
      throw new Error("connection lost after commit");
    }).mockResolvedValueOnce({ data: null, error: null });
    adminFrom.mockImplementation(() => query(tokenHashes.map((token_hash) => ({ envelope_id: envelopeId, token_hash }))));

    const result = await createAndSendSignatureEnvelopeAction({}, form());

    expect(result.success).toContain("Circuit activé");
    expect(result.invitationLinks).toHaveLength(2);
    expect(adminFrom).toHaveBeenCalledWith("signature_participants");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("does not activate or claim recovery when only some participant rows are found", async () => {
    rpc.mockImplementationOnce(async () => { throw new Error("connection lost after commit"); });
    adminFrom.mockReturnValue(query([]));

    const result = await createAndSendSignatureEnvelopeAction({}, form());

    expect(result.error).toContain("confirmation incertaine");
    expect(result.invitationLinks).toBeUndefined();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("recognizes a committed activation when the send RPC response is lost", async () => {
    rpc.mockResolvedValueOnce({ data: envelopeId, error: null })
      .mockImplementationOnce(async () => { throw new Error("response lost after activation"); });
    adminFrom.mockReturnValue(query({ status: "sent", sent_at: new Date().toISOString() }));

    const result = await createAndSendSignatureEnvelopeAction({}, form());

    expect(result.success).toContain("Circuit activé");
    expect(result.invitationLinks).toHaveLength(2);
    expect(adminFrom).toHaveBeenCalledWith("signature_envelopes");
  });

  it("keeps invitation links but does not claim activation when its outcome cannot be verified", async () => {
    rpc.mockResolvedValueOnce({ data: envelopeId, error: null })
      .mockImplementationOnce(async () => { throw new Error("response lost"); });
    adminFrom.mockReturnValue(query(null, { message: "database unavailable" }));

    const result = await createAndSendSignatureEnvelopeAction({}, form());

    expect(result.error).toContain("activation n’est pas confirmée");
    expect(result.invitationLinks).toHaveLength(2);
    expect(result.success).toBeUndefined();
  });
});
