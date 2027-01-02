"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { dispatchOrganizationAutomationEvent } from "@/lib/automations/dispatch-event";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DocumentActionState { error?: string; success?: string; documentId?: string; paymentId?: string; }

async function dispatchDocumentAutomation(input: { organizationId: string; eventType: string; payload: Record<string, unknown> }) {
  try {
    await dispatchOrganizationAutomationEvent({ ...input, eventId: randomUUID() });
  } catch (error) {
    console.error("Business action succeeded but automation dispatch failed:", input.eventType, error);
  }
}

const identifiers = z.object({ organizationId: z.string().uuid(), documentId: z.string().uuid() });

export async function issueSalesDocumentAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = identifiers.safeParse({ organizationId: formData.get("organizationId"), documentId: formData.get("documentId") });
  if (!parsed.success) return { error: "Document invalide." };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.from("sales_documents")
    .update({ status: "sent" })
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .eq("status", "draft")
    .select("id")
    .maybeSingle();
  if (error || !data) return { error: "Émission impossible. Vérifiez vos droits et assurez-vous que le document contient au moins une ligne." };
  await dispatchDocumentAutomation({
    organizationId: parsed.data.organizationId, eventType: "document.issued",
    payload: { documentId: parsed.data.documentId, status: "sent" },
  });
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Document émis. Les lignes sont maintenant verrouillées pour modification." };
}


export async function acceptSalesQuoteAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = identifiers.safeParse({ organizationId: formData.get("organizationId"), documentId: formData.get("documentId") });
  if (!parsed.success) return { error: "Devis invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.from("sales_documents")
    .update({ status: "accepted" })
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .eq("document_type", "quote")
    .eq("status", "sent")
    .select("id")
    .maybeSingle();
  if (error || !data) return { error: "Acceptation impossible. Vérifiez que le devis a été émis et que votre rôle permet cette action." };

  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Acceptation du devis enregistrée. Vous pouvez maintenant préparer la facture." };
}

export async function rejectSalesQuoteAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = identifiers.safeParse({ organizationId: formData.get("organizationId"), documentId: formData.get("documentId") });
  if (!parsed.success) return { error: "Devis invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.from("sales_documents")
    .update({ status: "rejected" })
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .eq("document_type", "quote")
    .eq("status", "sent")
    .select("id")
    .maybeSingle();
  if (error || !data) return { error: "Refus impossible. Vérifiez que le devis a été émis et que votre rôle permet cette action." };

  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Refus du devis enregistré. Il ne peut plus être converti en facture." };
}

const quoteConversionSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().optional(),
}).superRefine((value, ctx) => {
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance précède la date d'émission." });
  }
});

export async function convertAcceptedQuoteAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = quoteConversionSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paramètres de conversion invalides." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("convert_accepted_quote_to_invoice", {
    target_organization_id: parsed.data.organizationId,
    target_quote_id: parsed.data.documentId,
    target_issue_date: parsed.data.issueDate,
    target_due_date: parsed.data.dueDate ?? null,
  });
  if (error) {
    if (error.code === "23505") return { error: "Ce devis a déjà été converti en facture." };
    if (error?.code === "23514") return { error: "Seul un devis accepté et complet peut être converti." };
    if (error.code === "42501") return { error: "Votre rôle ne permet pas cette opération." };
    return { error: "La conversion n'a pas abouti. Vérifiez le statut du devis et les migrations." };
  }

  await dispatchDocumentAutomation({
    organizationId: parsed.data.organizationId, eventType: "document.created",
    payload: { documentId: data, documentType: "invoice", sourceQuoteId: parsed.data.documentId, status: "draft" },
  });
  revalidatePath(`/app/${parsed.data.organizationId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${data}`);
  return { success: "Facture brouillon créée à partir du devis accepté.", documentId: data };
}

const paymentSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  accountId: z.string().uuid(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  paymentDate: z.iso.date(),
  method: z.enum(["cash", "bank_transfer", "mobile_money", "card", "cheque", "other"]),
  reference: z.string().trim().max(160).optional(),
  idempotencyKey: z.string().uuid(),
});

export async function recordSalesPaymentAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = paymentSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    amountMinor: Number(formData.get("amountMinor")),
    accountId: formData.get("accountId"),
    currency: formData.get("currency"),
    paymentDate: formData.get("paymentDate"),
    method: formData.get("method"),
    reference: formData.get("reference") || undefined,
    idempotencyKey: formData.get("idempotencyKey"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paiement invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const requestFingerprint = createHash("sha256").update(JSON.stringify({
    organizationId: parsed.data.organizationId,
    documentId: parsed.data.documentId,
    amountMinor: parsed.data.amountMinor,
    accountId: parsed.data.accountId,
    currency: parsed.data.currency,
    paymentDate: parsed.data.paymentDate,
    method: parsed.data.method,
    reference: parsed.data.reference ?? null,
  })).digest("hex");

  // Fast replay path: a committed payment is returned without creating a new
  // receipt, ledger entry, or automation event.
  const findExistingPayment = () => supabase.from("sales_payments")
    .select("id,request_fingerprint")
    .eq("organization_id", parsed.data.organizationId)
    .eq("idempotency_key", parsed.data.idempotencyKey)
    .maybeSingle();

  const { data: existing } = await findExistingPayment();
  if (existing) {
    if (existing.request_fingerprint !== requestFingerprint) {
      return { error: "Cette clé de paiement a déjà été utilisée avec des données différentes. Recommencez avec une nouvelle opération." };
    }
    revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
    revalidatePath(`/app/${parsed.data.organizationId}`);
    revalidatePath(`/app/${parsed.data.organizationId}/cash`);
    return { success: "Ce paiement avait déjà été enregistré. Aucun nouvel encaissement n'a été créé.", paymentId: existing.id };
  }

  const { data: payment, error } = await supabase.from("sales_payments").insert({
    organization_id: parsed.data.organizationId,
    sales_document_id: parsed.data.documentId,
    amount_minor: parsed.data.amountMinor,
    currency: parsed.data.currency,
    payment_date: parsed.data.paymentDate,
    method: parsed.data.method,
    reference: parsed.data.reference ?? null,
    recorded_by: auth.user.id,
    account_id: parsed.data.accountId,
    idempotency_key: parsed.data.idempotencyKey,
    request_fingerprint: requestFingerprint,
  }).select("id").maybeSingle();

  if (error || !payment) {
    // A concurrent retry can lose the unique-index race. Re-read after any
    // insert failure because the winning transaction may just have committed.
    const { data: replay } = await findExistingPayment();
    if (replay) {
      if (replay.request_fingerprint !== requestFingerprint) {
        return { error: "Cette clé de paiement a déjà été utilisée avec des données différentes. Recommencez avec une nouvelle opération." };
      }
      revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
      revalidatePath(`/app/${parsed.data.organizationId}`);
      revalidatePath(`/app/${parsed.data.organizationId}/cash`);
      return { success: "Ce paiement avait déjà été enregistré. Aucun nouvel encaissement n'a été créé.", paymentId: replay.id };
    }
    if (error?.code === "23514") return { error: "Paiement refusé : vérifiez le solde, le compte actif et la date." };
    if (error?.code === "23505") return { error: "Cette opération de paiement entre en conflit avec un enregistrement existant." };
    return { error: "Le paiement n'a pas pu être enregistré." };
  }
  await dispatchDocumentAutomation({
    organizationId: parsed.data.organizationId, eventType: "payment.recorded",
    payload: {
      paymentId: payment.id, documentId: parsed.data.documentId,
      amountMinor: parsed.data.amountMinor, currency: parsed.data.currency,
      paymentDate: parsed.data.paymentDate, method: parsed.data.method,
    },
  });
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Paiement enregistré. Un reçu numéroté est maintenant disponible dans le journal des paiements.", paymentId: payment.id };
}


const creditNoteLineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.coerce.number().positive().max(1_000_000),
  unitPriceMinor: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  taxRate: z.coerce.number().min(0).max(100),
});
const creditNoteSchema = z.object({
  organizationId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  issueDate: z.iso.date(),
  notes: z.string().trim().max(10000).optional(),
  lines: z.array(creditNoteLineSchema).min(1).max(100),
});

export async function createCreditNoteAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  let rawLines: unknown;
  try { rawLines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les lignes de l'avoir sont invalides." }; }
  const parsed = creditNoteSchema.safeParse({
    organizationId: formData.get("organizationId"),
    invoiceId: formData.get("invoiceId"),
    issueDate: formData.get("issueDate"),
    notes: formData.get("notes") || undefined,
    lines: rawLines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Avoir invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("create_credit_note_from_invoice", {
    target_organization_id: parsed.data.organizationId,
    target_invoice_id: parsed.data.invoiceId,
    target_issue_date: parsed.data.issueDate,
    target_notes: parsed.data.notes ?? null,
    target_lines: parsed.data.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit_price_minor: line.unitPriceMinor,
      tax_rate: line.taxRate,
    })),
  });
  if (error) {
    if (error.code === "23514") return { error: "Le montant de l'avoir dépasse le crédit encore disponible ou la facture n'est pas éligible." };
    if (error.code === "42501") return { error: "La création d'un avoir est réservée aux gestionnaires." };
    return { error: "La création de l'avoir a échoué. Vérifiez les migrations et les données de la facture." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.invoiceId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Avoir brouillon créé. Vérifiez-le avant de l'émettre.", documentId: data };
}

const refundSchema = z.object({
  organizationId: z.string().uuid(),
  invoiceId: z.string().uuid(),
  creditNoteId: z.string().uuid().optional(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  accountId: z.string().uuid(),
  refundDate: z.iso.date(),
  method: z.enum(["cash", "bank_transfer", "mobile_money", "card", "cheque", "other"]),
  reference: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function recordSalesRefundAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = refundSchema.safeParse({
    organizationId: formData.get("organizationId"),
    invoiceId: formData.get("invoiceId"),
    creditNoteId: formData.get("creditNoteId") || undefined,
    amountMinor: Number(formData.get("amountMinor")),
    accountId: formData.get("accountId"),
    refundDate: formData.get("refundDate"),
    method: formData.get("method"),
    reference: formData.get("reference") || undefined,
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Remboursement invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: invoice, error: invoiceError } = await supabase.from("sales_documents")
    .select("currency")
    .eq("id", parsed.data.invoiceId)
    .eq("organization_id", parsed.data.organizationId)
    .eq("document_type", "invoice")
    .maybeSingle();
  if (invoiceError || !invoice) return { error: "Facture introuvable ou inaccessible." };

  const { data: refund, error } = await supabase.from("sales_refunds").insert({
    organization_id: parsed.data.organizationId,
    sales_document_id: parsed.data.invoiceId,
    credit_note_id: parsed.data.creditNoteId ?? null,
    amount_minor: parsed.data.amountMinor,
    currency: invoice.currency,
    refund_date: parsed.data.refundDate,
    method: parsed.data.method,
    reference: parsed.data.reference ?? null,
    notes: parsed.data.notes ?? null,
    recorded_by: auth.user.id,
    account_id: parsed.data.accountId,
  }).select("id").maybeSingle();
  if (error || !refund) {
    if (error?.code === "23514") return { error: "Remboursement refusé : vérifiez les encaissements, le compte actif et la date." };
    if (error?.code === "42501") return { error: "L'enregistrement d'un remboursement est réservé aux gestionnaires." };
    return { error: "Le remboursement n'a pas pu être enregistré." };
  }
  await dispatchDocumentAutomation({
    organizationId: parsed.data.organizationId,
    eventType: "refund.recorded",
    payload: {
      refundId: refund.id,
      documentId: parsed.data.invoiceId,
      creditNoteId: parsed.data.creditNoteId ?? null,
      amountMinor: parsed.data.amountMinor,
      currency: invoice.currency,
      refundDate: parsed.data.refundDate,
      method: parsed.data.method,
    },
  });
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.invoiceId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Remboursement enregistré et affecté au compte sélectionné." };
}
