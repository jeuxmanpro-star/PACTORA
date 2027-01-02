import { describe, expect, it } from "vitest";
import { createManualPaymentFingerprint } from "./payment-idempotency";

const base = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  documentId: "22222222-2222-4222-8222-222222222222",
  amountMinor: 5000,
  accountId: "33333333-3333-4333-8333-333333333333",
  currency: "XOF",
  paymentDate: "2027-01-02",
  method: "mobile_money",
};

describe("manual payment idempotency fingerprint", () => {
  it("is stable for the same normalized payment intent", () => {
    expect(createManualPaymentFingerprint(base)).toBe(createManualPaymentFingerprint({
      ...base,
      reference: null,
    }));
  });

  it("changes when any financially meaningful field changes", () => {
    const original = createManualPaymentFingerprint(base);
    expect(createManualPaymentFingerprint({ ...base, amountMinor: 6000 })).not.toBe(original);
    expect(createManualPaymentFingerprint({ ...base, accountId: "44444444-4444-4444-8444-444444444444" })).not.toBe(original);
    expect(createManualPaymentFingerprint({ ...base, documentId: "55555555-5555-4555-8555-555555555555" })).not.toBe(original);
    expect(createManualPaymentFingerprint({ ...base, reference: "MM-123" })).not.toBe(original);
  });

  it("produces a lowercase SHA-256 digest", () => {
    expect(createManualPaymentFingerprint(base)).toMatch(/^[a-f0-9]{64}$/);
  });
});
