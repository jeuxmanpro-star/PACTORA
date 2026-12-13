"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const lineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.number().positive().max(1_000_000).refine((value) => Number.isInteger(value * 1000), "La quantité ne peut pas dépasser 3 décimales."),
  unit_price_minor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  tax_rate: z.number().min(0).max(100),
});
const documentSchema = z.object({
  organizationId: z.string().uuid(),
  contactId: z.string().uuid().optional(),
  documentNumber: z.string().trim().min(1).max(80),
  documentType: z.enum(["quote", "invoice", "proforma", "credit_note", "purchase_order", "delivery_note"]),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().max(10000).optional(),
  lines: z.array(lineSchema).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance précède la date d'émission." });
  }
});

export interface SalesDocumentActionState { error?: string; success?: string; documentId?: string; }

export async function createSalesDocumentAction(_previous: SalesDocumentActionState, formData: FormData): Promise<SalesDocumentActionState> {
  let rawLines: unknown;
  try { rawLines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les lignes du document sont invalides." }; }

  const parsed = documentSchema.safeParse({
    organizationId: formData.get("organizationId"),
    contactId: formData.get("contactId") || undefined,
    documentNumber: formData.get("documentNumber"),
    documentType: formData.get("documentType"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate") || undefined,
    currency: formData.get("currency"),
    notes: formData.get("notes") || undefined,
    lines: rawLines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs du document." };

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("create_sales_document_with_lines", {
    target_organization_id: parsed.data.organizationId,
    target_contact_id: parsed.data.contactId ?? null,
    target_document_number: parsed.data.documentNumber,
    target_document_type: parsed.data.documentType,
    target_currency: parsed.data.currency,
    target_issue_date: parsed.data.issueDate,
    target_due_date: parsed.data.dueDate ?? null,
    target_notes: parsed.data.notes ?? null,
    target_lines: parsed.data.lines,
  });
  if (error) {
    if (error.code === "23505") return { error: "Ce numéro de document existe déjà dans cet espace." };
    if (error.code === "42501") return { error: "Vous n'avez pas accès à cette organisation." };
    return { error: "Le document n'a pas pu être créé. Vérifiez les migrations et les données saisies." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Document enregistré. Les totaux ont été calculés et contrôlés par la base de données.", documentId: data };
}
