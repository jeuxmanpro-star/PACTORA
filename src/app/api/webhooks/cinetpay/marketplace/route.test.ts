import { beforeEach, describe, expect, it, vi } from "vitest";

const { createAdmin } = vi.hoisted(() => ({ createAdmin: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: createAdmin }));
vi.mock("@/lib/marketplace/cinetpay", () => ({ verifyCinetPayPayment: vi.fn() }));

import { POST } from "./route";

describe("CinetPay marketplace webhook body limits", () => {
 beforeEach(() => vi.clearAllMocks());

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
