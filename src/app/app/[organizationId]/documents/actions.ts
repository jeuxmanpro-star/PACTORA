"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DocumentActionState { error?: string; success?: string; documentId?: string; }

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
    if (error.code === "23514") return { error: "Seul un devis accepté et complet peut être converti." };
    if (error.code === "42501") return { error: "Votre rôle ne permet pas cette opération." };
    return { error: "La conversion n'a pas abouti. Vérifiez le statut du devis et les migrations." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${data}`);
  return { success: "Facture brouillon créée à partir du devis accepté.", documentId: data };
}

const paymentSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: z.string().regex(/^[A-Z]{3}$/),
  paymentDate: z.iso.date(),
  method: z.enum(["cash", "bank_transfer", "mobile_money", "card", "cheque", "other"]),
  reference: z.string().trim().max(160).optional(),
});

export async function recordSalesPaymentAction(_previous: DocumentActionState, formData: FormData): Promise<DocumentActionState> {
  const parsed = paymentSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    amountMinor: Number(formData.get("amountMinor")),
    currency: formData.get("currency"),
    paymentDate: formData.get("paymentDate"),
    method: formData.get("method"),
    reference: formData.get("reference") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paiement invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.from("sales_payments").insert({
    organization_id: parsed.data.organizationId,
    sales_document_id: parsed.data.documentId,
    amount_minor: parsed.data.amountMinor,
    currency: parsed.data.currency,
    payment_date: parsed.data.paymentDate,
    method: parsed.data.method,
    reference: parsed.data.reference ?? null,
    recorded_by: auth.user.id,
  });
  if (error) {
    if (error.code === "23514") return { error: "Paiement refusé : le montant dépasse le solde ou le document n'accepte plus de paiement." };
    return { error: "Le paiement n'a pas pu être enregistré." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Paiement enregistré. Le statut du document a été recalculé." };
}
