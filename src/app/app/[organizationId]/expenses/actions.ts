"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface ExpenseActionState { error?: string; success?: string; expenseId?: string; }

const expenseLineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.coerce.number().positive().max(1_000_000),
  unitPriceMinor: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  taxRate: z.coerce.number().min(0).max(100),
});
const expenseSchema = z.object({
  organizationId: z.string().uuid(),
  supplierContactId: z.string().uuid().optional(),
  category: z.enum(["rent","utilities","payroll","transport","supplies","equipment","marketing","telecom","taxes","insurance","maintenance","professional_services","other"]),
  description: z.string().trim().min(2).max(240),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().trim().max(5000).optional(),
  lines: z.array(expenseLineSchema).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance ne peut pas précéder la date de dépense." });
  }
});

export async function createExpenseAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  let rawLines: unknown;
  try { rawLines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les lignes de dépense sont invalides." }; }
  const parsed = expenseSchema.safeParse({
    organizationId: formData.get("organizationId"),
    supplierContactId: formData.get("supplierContactId") || undefined,
    category: formData.get("category"),
    description: formData.get("description"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate") || undefined,
    currency: formData.get("currency"),
    notes: formData.get("notes") || undefined,
    lines: rawLines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Données de dépense invalides." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("create_expense_with_lines", {
    target_organization_id: parsed.data.organizationId,
    target_supplier_contact_id: parsed.data.supplierContactId ?? null,
    target_category: parsed.data.category,
    target_description: parsed.data.description,
    target_issue_date: parsed.data.issueDate,
    target_due_date: parsed.data.dueDate ?? null,
    target_currency: parsed.data.currency,
    target_notes: parsed.data.notes ?? null,
    target_lines: parsed.data.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit_price_minor: line.unitPriceMinor,
      tax_rate: line.taxRate,
    })),
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de créer une dépense dans cet espace." };
    if (error.code === "22023" || error.code === "23514") return { error: "La dépense est invalide. Vérifiez les dates, les lignes et le fournisseur." };
    return { error: "La création de la dépense a échoué. Vérifiez les données et les migrations." };
  }
  if (!data) return { error: "La base n'a retourné aucun identifiant de dépense." };

  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId);
  return { success: "Dépense enregistrée en brouillon.", expenseId: data };
}

const expenseActionSchema = z.object({
  organizationId: z.string().uuid(),
  expenseId: z.string().uuid(),
});

export async function approveExpenseAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const parsed = expenseActionSchema.safeParse({
    organizationId: formData.get("organizationId"),
    expenseId: formData.get("expenseId"),
  });
  if (!parsed.success) return { error: "Dépense invalide." };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("approve_expense", {
    target_organization_id: parsed.data.organizationId,
    target_expense_id: parsed.data.expenseId,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables de l'organisation peuvent approuver une dépense." };
    if (error.code === "23514") return { error: "Cette dépense ne peut pas être approuvée dans son état actuel ou son total est nul." };
    return { error: "L'approbation n'a pas abouti." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  return { success: "Dépense approuvée. Ses conditions financières sont maintenant verrouillées." };
}

const paymentSchema = z.object({
  organizationId: z.string().uuid(),
  expenseId: z.string().uuid(),
  amountMinor: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  paymentDate: z.iso.date(),
  method: z.enum(["cash","bank_transfer","mobile_money","card","cheque","other"]),
  cashAccountId: z.string().uuid(),
  reference: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
});

export async function recordExpensePaymentAction(_previous: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const parsed = paymentSchema.safeParse({
    organizationId: formData.get("organizationId"),
    expenseId: formData.get("expenseId"),
    amountMinor: formData.get("amountMinor"),
    paymentDate: formData.get("paymentDate"),
    method: formData.get("method"),
    cashAccountId: formData.get("cashAccountId"),
    reference: formData.get("reference") || undefined,
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paiement invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("record_expense_payment_with_account", {
    target_organization_id: parsed.data.organizationId,
    target_expense_id: parsed.data.expenseId,
    target_amount_minor: parsed.data.amountMinor,
    target_payment_date: parsed.data.paymentDate,
    target_method: parsed.data.method,
    target_account_id: parsed.data.cashAccountId,
    target_reference: parsed.data.reference ?? null,
    target_notes: parsed.data.notes ?? null,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables peuvent enregistrer un décaissement." };
    if (error.code === "23514") return { error: "Le paiement dépasse le solde restant ou la dépense n'est pas approuvée." };
    return { error: "Le décaissement n'a pas pu être enregistré." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses");
  revalidatePath("/app/" + parsed.data.organizationId + "/expenses/" + parsed.data.expenseId);
  return { success: "Décaissement ajouté au journal. Le solde a été recalculé." };
}
