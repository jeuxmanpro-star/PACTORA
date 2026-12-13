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
export type ContactInput = z.infer<typeof contactSchema>;
export type SalesDocumentInput = z.infer<typeof salesDocumentSchema>;
export type SalesPaymentInput = z.infer<typeof salesPaymentSchema>;
