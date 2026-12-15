import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendSignatureInvitationEmail, type SignatureInvitationEmailInput } from "./resend";

const input: SignatureInvitationEmailInput = {
  to: "signer@example.test",
  signerName: "Alice <Test>",
  organizationName: "Entreprise & Fils",
  documentTitle: "Contrat <2026>",
  invitationUrl: "https://pactora.example/sign/secure-token",
  requestId: "10000000-0000-4000-8000-000000000001",
  signerId: "20000000-0000-4000-8000-000000000002",
  expiresAt: "2026-12-20T12:00:00.000Z",
};

const originalApiKey = process.env.RESEND_API_KEY;
const originalFrom = process.env.PACTORA_FROM_EMAIL;

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test_only";
  process.env.PACTORA_FROM_EMAIL = "PACTORA <signatures@example.test>";
});

afterEach(() => {
  if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = originalApiKey;
  if (originalFrom === undefined) delete process.env.PACTORA_FROM_EMAIL;
  else process.env.PACTORA_FROM_EMAIL = originalFrom;
  vi.unstubAllGlobals();
});

describe("Resend signature invitation delivery", () => {
  it("does not attempt delivery when provider credentials are absent", async () => {
    delete process.env.RESEND_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendSignatureInvitationEmail(input)).resolves.toEqual({ status: "not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends an escaped transactional email with a stable idempotency key", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ id: "email_123" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendSignatureInvitationEmail(input)).resolves.toEqual({
      status: "sent",
      providerMessageId: "email_123",
    });
    expect(fetchMock).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer re_test_only",
        "Idempotency-Key": "pactora-signature-10000000-0000-4000-8000-000000000001-20000000-0000-4000-8000-000000000002",
      }),
    }));
    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(requestBody.to).toEqual(["signer@example.test"]);
    expect(requestBody.html).toContain("Alice &lt;Test&gt;");
    expect(requestBody.html).toContain("Entreprise &amp; Fils");
    expect(requestBody.html).toContain("Contrat &lt;2026&gt;");
    expect(requestBody.html).toContain("https://pactora.example/sign/secure-token");
  });

  it("uses a new idempotency key for each rotated invitation token", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ id: "email_renewed" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await sendSignatureInvitationEmail({ ...input, deliveryAttemptId: "a1b2c3d4e5f60718" });
    const requestInit = fetchMock.mock.calls[0]?.[1];
    expect(requestInit?.headers).toEqual(expect.objectContaining({
      "Idempotency-Key": "pactora-signature-10000000-0000-4000-8000-000000000001-20000000-0000-4000-8000-000000000002-a1b2c3d4e5f60718",
    }));
  });

  it("records a stable provider error code for HTTP failures", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ message: "rate limited" }), { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendSignatureInvitationEmail(input)).resolves.toEqual({
      status: "failed",
      errorCode: "http_429",
    });
  });

  it("converts network failures into a safe error code", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => { throw new Error("private network detail"); });
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendSignatureInvitationEmail(input)).resolves.toEqual({
      status: "failed",
      errorCode: "network_error",
    });
  });

  it("rejects a successful provider response without a message identifier", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({}), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendSignatureInvitationEmail(input)).resolves.toEqual({
      status: "failed",
      errorCode: "invalid_provider_response",
    });
  });
});
