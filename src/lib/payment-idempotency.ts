import { createHash } from "node:crypto";

export interface ManualPaymentFingerprintInput {
  organizationId: string;
  documentId: string;
  amountMinor: number;
  accountId: string;
  currency: string;
  paymentDate: string;
  method: string;
  reference?: string | null;
}

/** Stable SHA-256 binding between one idempotency key and its payment payload. */
export function createManualPaymentFingerprint(input: ManualPaymentFingerprintInput): string {
  return createHash("sha256").update(JSON.stringify({
    organizationId: input.organizationId,
    documentId: input.documentId,
    amountMinor: input.amountMinor,
    accountId: input.accountId,
    currency: input.currency,
    paymentDate: input.paymentDate,
    method: input.method,
    reference: input.reference ?? null,
  })).digest("hex");
}
