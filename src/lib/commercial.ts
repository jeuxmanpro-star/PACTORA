import { z } from "zod";

export const commercialCurrencySchema = z.string().regex(/^[A-Z]{3}$/);
export const contactSchema = z.object({
  kind: z.enum(["customer", "supplier", "both"]),
  displayName: z.string().trim().min(2).max(180),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional(),
  taxIdentifier: z.string().trim().max(80).optional(),
  address: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(5000).optional(),
});
export const salesDocumentTypeSchema = z.enum(["quote", "invoice", "proforma", "credit_note", "purchase_order", "delivery_note"]);
export const salesDocumentStatusSchema = z.enum(["draft", "sent", "accepted", "rejected", "partially_paid", "paid", "overdue", "void"]);
export const salesDocumentSchema = z.object({
  documentNumber: z.string().trim().min(1).max(80),
  documentType: salesDocumentTypeSchema,
  status: salesDocumentStatusSchema.default("draft"),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().optional(),
  currency: commercialCurrencySchema.default("XOF"),
  subtotalMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  taxMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  totalMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  notes: z.string().max(10000).optional(),
}).superRefine((value, ctx) => {
  if (value.totalMinor !== value.subtotalMinor + value.taxMinor) {
    ctx.addIssue({ code: "custom", path: ["totalMinor"], message: "Le total doit égaler le sous-total plus les taxes." });
  }
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance ne peut précéder la date d'émission." });
  }
});
export const salesPaymentSchema = z.object({
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: commercialCurrencySchema,
  paymentDate: z.iso.date(),
  method: z.enum(["cash", "bank_transfer", "mobile_money", "card", "cheque", "other"]),
  reference: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export const salesLineInputSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantityMilli: z.number().int().positive().max(1_000_000_000),
  unitPriceMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  taxRateBasisPoints: z.number().int().min(0).max(10_000),
});

export type ContactInput = z.infer<typeof contactSchema>;
export type SalesDocumentInput = z.infer<typeof salesDocumentSchema>;
export type SalesPaymentInput = z.infer<typeof salesPaymentSchema>;
export type SalesLineInput = z.infer<typeof salesLineInputSchema>;

/** Remaining invoice balance: gross invoice minus issued credits and payments, plus cash refunds. */
export function calculateNetReceivableOutstanding(input: { invoiceMinor: bigint; paidMinor: bigint; creditedMinor: bigint; refundedMinor: bigint }): bigint {
  for (const [name, amount] of Object.entries(input)) {
    if (amount < 0n) throw new RangeError(`${name} must be non-negative`);
  }
  return input.invoiceMinor - input.creditedMinor - input.paidMinor + input.refundedMinor;
}

export interface CalculatedSalesLine extends SalesLineInput {
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export interface CalculatedSalesTotals {
  lines: CalculatedSalesLine[];
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
}

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Le montant dépasse la précision entière sûre.");
  }
  return Number(value);
}

/** Exact integer arithmetic: quantity is in thousandths and tax in basis points. */
export function calculateSalesTotals(input: SalesLineInput[]): CalculatedSalesTotals {
  if (input.length === 0) throw new Error("Un document doit contenir au moins une ligne.");
  const lines = input.map((raw) => {
    const line = salesLineInputSchema.parse(raw);
    const subtotal = roundHalfUp(BigInt(line.quantityMilli) * BigInt(line.unitPriceMinor), 1000n);
    const tax = roundHalfUp(subtotal * BigInt(line.taxRateBasisPoints), 10_000n);
    return {
      ...line,
      subtotalMinor: safeNumber(subtotal),
      taxMinor: safeNumber(tax),
      totalMinor: safeNumber(subtotal + tax),
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + BigInt(line.subtotalMinor), 0n);
  const tax = lines.reduce((sum, line) => sum + BigInt(line.taxMinor), 0n);
  return {
    lines,
    subtotalMinor: safeNumber(subtotal),
    taxMinor: safeNumber(tax),
    totalMinor: safeNumber(subtotal + tax),
  };
}
