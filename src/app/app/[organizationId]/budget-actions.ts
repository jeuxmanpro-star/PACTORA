"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const budgetLineSchema = z.object({
  category: z.enum(["rent", "utilities", "payroll", "transport", "supplies", "equipment", "marketing", "telecom", "taxes", "insurance", "maintenance", "professional_services", "other"]),
  amount_minor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
const budgetSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  lines: z.array(budgetLineSchema).min(1).max(13),
}).superRefine((value, ctx) => {
  if (value.periodEnd < value.periodStart) {
    ctx.addIssue({ code: "custom", path: ["periodEnd"], message: "La fin de période précède le début." });
  }
  if (new Set(value.lines.map((line) => line.category)).size !== value.lines.length) {
    ctx.addIssue({ code: "custom", path: ["lines"], message: "Une catégorie ne peut apparaître qu'une fois." });
  }
});

export type BudgetActionState = { error?: string; success?: string; budgetId?: string };

export async function saveExpenseBudgetAction(
  _previous: BudgetActionState,
  formData: FormData,
): Promise<BudgetActionState> {
  let lines: unknown;
  try { lines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les allocations budgétaires sont invalides." }; }

  const parsed = budgetSchema.safeParse({
    organizationId: formData.get("organizationId"),
    name: formData.get("name"),
    periodStart: formData.get("periodStart"),
    periodEnd: formData.get("periodEnd"),
    currency: formData.get("currency"),
    lines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les données du budget." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service de données n'est pas disponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour enregistrer ce budget." };

  const { data, error } = await supabase.rpc("save_expense_budget", {
    target_organization_id: parsed.data.organizationId,
    target_budget_id: null,
    target_name: parsed.data.name,
    target_period_start: parsed.data.periodStart,
    target_period_end: parsed.data.periodEnd,
    target_currency: parsed.data.currency,
    target_lines: parsed.data.lines,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables autorisés peuvent créer un budget." };
    if (error.code === "23505") return { error: "Un budget existe déjà pour cette période et cette devise." };
    return { error: "Le budget n'a pas pu être enregistré. Vérifiez les migrations et les allocations." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/budgets`);
  return { success: "Brouillon budgétaire enregistré. Vérifiez les allocations avant activation.", budgetId: data };
}

export async function activateExpenseBudgetAction(
  _previous: BudgetActionState,
  formData: FormData,
): Promise<BudgetActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const budgetId = z.string().uuid().safeParse(formData.get("budgetId"));
  if (!organizationId.success || !budgetId.success) return { error: "Référence de budget invalide." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service de données n'est pas disponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour activer ce budget." };

  const { error } = await supabase.rpc("activate_expense_budget", {
    target_organization_id: organizationId.data,
    target_budget_id: budgetId.data,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les responsables autorisés peuvent activer un budget." };
    if (error.code === "23514") return { error: "Activation impossible : vérifiez les allocations et les chevauchements de période." };
    return { error: "Le budget n'a pas pu être activé." };
  }
  revalidatePath(`/app/${organizationId.data}/budgets`);
  return { success: "Budget activé. Ses allocations sont désormais verrouillées." };
}
