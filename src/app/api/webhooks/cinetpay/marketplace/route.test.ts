import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAdmin, query, rpc, verify } = vi.hoisted(() => ({
 createAdmin: vi.fn(),
 query: { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() },
 rpc: vi.fn(),
 verify: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: createAdmin }));
vi.mock("@/lib/marketplace/cinetpay", () => ({ verifyCinetPayPayment: verify }));

import { POST } from "./route";

describe("CinetPay marketplace webhook body limits", () => {
 beforeEach(() => {
  vi.clearAllMocks();
  createAdmin.mockReturnValue({ from: vi.fn(() => query), rpc });
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({
   data: {
    id: "attempt-1",
    order_id: "order-1",
    provider_code: "cinetpay",
    provider_merchant_ref: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    provider_transaction_ref: "transaction-1",
    provider_notify_token: "notify-token-123456",
    amount_minor: 1000,
    currency: "XOF",
    status: "processing",
   },
   error: null,
  });
  rpc.mockResolvedValue({ error: null });
  verify.mockResolvedValue({
   merchant_transaction_id: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
   transaction_id: "transaction-1",
   status: "SUCCESS",
   code: "100",
   amount: 1000,
   currency: "XOF",
  });
 });

 it("rejects a declared oversized body before touching billing records", async () => {
  const request = new Request("https://pactora.test/api/webhooks/cinetpay/marketplace", {
   method: "POST",
   headers: { "content-type": "application/json", "content-length": "16385" },
   body: "{}",
  });
  const response = await POST(request);
  expect(response.status).toBe(413);
  expect(createAdmin).not.toHaveBeenCalled();
 });

 it("stops reading a chunked body as soon as it exceeds the byte limit", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
   start(controller) {
    controller.enqueue(new Uint8Array(16_384));
    controller.enqueue(new Uint8Array([1]));
   },
   cancel() { cancelled = true; },
  });
  const request = new Request("https://pactora.test/api/webhooks/cinetpay/marketplace", {
   method: "POST",
   headers: { "content-type": "application/json" },
   body,
   duplex: "half",
  } as RequestInit & { duplex: "half" });
  const response = await POST(request);
  expect(response.status).toBe(413);
  expect(cancelled).toBe(true);
  expect(createAdmin).not.toHaveBeenCalled();
 });
});

describe("CinetPay canonical payment verification", () => {
 beforeEach(() => {
  vi.clearAllMocks();
  createAdmin.mockReturnValue({ from: vi.fn(() => query), rpc });
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({
   data: {
    id: "attempt-1",
    order_id: "order-1",
    provider_code: "cinetpay",
    provider_merchant_ref: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    provider_transaction_ref: "transaction-1",
    provider_notify_token: "notify-token-123456",
    amount_minor: 1000,
    currency: "XOF",
    status: "processing",
   },
   error: null,
  });
  rpc.mockResolvedValue({ error: null });
  verify.mockResolvedValue({
   merchant_transaction_id: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
   transaction_id: "transaction-1",
   status: "SUCCESS",
   code: "100",
   amount: 1000,
   currency: "XOF",
  });
 });

 async function sendWebhook() {
  return POST(new Request("https://pactora.test/api/webhooks/cinetpay/marketplace", {
   method: "POST",
   headers: { "content-type": "application/json" },
   body: JSON.stringify({
    merchant_transaction_id: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    transaction_id: "transaction-1",
    notify_token: "notify-token-123456",
   }),
  }));
 }

 it("rejects a malformed canonical amount instead of treating it as absent", async () => {
  verify.mockResolvedValue({
   merchant_transaction_id: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
   transaction_id: "transaction-1",
   status: "SUCCESS",
   code: "100",
   amount: "not-a-number",
   currency: "XOF",
  });
  const response = await sendWebhook();
  expect(response.status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
 });

 it("rejects a malformed canonical currency instead of treating it as absent", async () => {
  verify.mockResolvedValue({
   merchant_transaction_id: "PTAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
   transaction_id: "transaction-1",
   status: "SUCCESS",
   code: "100",
   amount: 1000,
   currency: 123,
  });
  const response = await sendWebhook();
  expect(response.status).toBe(409);
  expect(rpc).not.toHaveBeenCalled();
 });
});
