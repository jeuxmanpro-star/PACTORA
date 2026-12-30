"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currencyFractionDigits } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function managerContext(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin","manager"].includes(membership.role)) return null;
  return supabase;
}

export type ReconciliationRuleActionState = { error?: string; success?: string };

function decimalToMinor(value: string | undefined, currency: string | undefined): string | null | undefined {
  if (!value?.trim()) return null;
  if (!currency) return undefined;
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return undefined;
  const digits = currencyFractionDigits(currency);
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > digits) return undefined;
  const minor = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0,digits) || "0");
  if (minor > 9_000_000_000_000_000_000n) return undefined;
  return minor.toString();
}

export async function saveReconciliationRuleAction(_previous: ReconciliationRuleActionState, formData: FormData): Promise<ReconciliationRuleActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    ruleId: z.string().uuid().or(z.literal("")).optional(),
    enabled: z.enum(["true","false"]).optional(),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional(),
    accountId: z.string().uuid().or(z.literal("")).optional(),
    direction: z.enum(["any","in","out"]),
    matchField: z.enum(["description","reference","either"]),
    operator: z.enum(["contains","starts_with","ends_with","exact"]),
    matchValue: z.string().trim().min(2).max(120),
    currency: z.string().regex(/^[A-Z]{3}$/).or(z.literal("")).optional(),
    minAmount: z.string().optional(),
    maxAmount: z.string().optional(),
    category: z.enum(["bank_fee","interest","bank_transfer","subscription","payroll","tax","customer_receipt","supplier_payment","mobile_money","cash_withdrawal","other"]),
    priority: z.coerce.number().int().min(0).max(1000),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Vérifiez le nom, le critère, la valeur et la catégorie de la règle." };
  const currency = parsed.data.currency || undefined;
  const minMinor = decimalToMinor(parsed.data.minAmount, currency);
  const maxMinor = decimalToMinor(parsed.data.maxAmount, currency);
  if (minMinor === undefined || maxMinor === undefined || ((parsed.data.minAmount || parsed.data.maxAmount) && !currency)) {
    return { error: "Les seuils doivent être des montants valides dans une devise sélectionnée." };
  }
  if (minMinor !== null && maxMinor !== null && BigInt(minMinor) > BigInt(maxMinor)) return { error: "Le montant minimum doit être inférieur ou égal au maximum." };
  let supabase;
  try { supabase = await managerContext(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("save_cash_reconciliation_rule", {
    target_organization_id: parsed.data.organizationId,
    target_rule_id: parsed.data.ruleId || null,
    target_account_id: parsed.data.accountId || null,
    target_name: parsed.data.name,
    target_description: parsed.data.description || "",
    target_direction: parsed.data.direction,
    target_match_field: parsed.data.matchField,
    target_match_operator: parsed.data.operator,
    target_match_value: parsed.data.matchValue,
    target_min_amount_minor: minMinor,
    target_max_amount_minor: maxMinor,
    target_currency: currency || null,
    target_suggested_category: parsed.data.category,
    target_priority: parsed.data.priority,
    target_enabled: parsed.data.enabled ? parsed.data.enabled === "true" : true,
  });
  if (error) return { error: error.code === "23505" ? "Une règle porte déjà ce nom dans cette organisation." : "La règle n’a pas pu être enregistrée. Vérifiez ses critères." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: parsed.data.ruleId ? "Règle mise à jour ; les suggestions ont été recalculées." : "Règle enregistrée. Les lignes ouvertes viennent d’être reclassées en suggestions, sans écriture comptable." };
}

export async function toggleReconciliationRuleAction(_previous: ReconciliationRuleActionState, formData: FormData): Promise<ReconciliationRuleActionState> {
  const parsed = z.object({ organizationId: z.string().uuid(), ruleId: z.string().uuid(), enabled: z.enum(["true","false"]) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Référence de règle invalide." };
  let supabase;
  try { supabase = await managerContext(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("set_cash_reconciliation_rule_enabled", {
    target_organization_id: parsed.data.organizationId,
    target_rule_id: parsed.data.ruleId,
    target_enabled: parsed.data.enabled === "true",
  });
  if (error) return { error: "Impossible de modifier cette règle." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: parsed.data.enabled === "true" ? "Règle réactivée." : "Règle désactivée. L’historique reste conservé." };
}


export async function applyReconciliationRulePresetAction(_previous: ReconciliationRuleActionState, formData: FormData): Promise<ReconciliationRuleActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    presetKey: z.string().regex(/^[a-z0-9-]{3,80}$/),
    accountId: z.string().optional(),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Modèle ou organisation invalide." };
  let supabase;
  try { supabase = await managerContext(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { data, error } = await supabase.rpc("apply_cash_reconciliation_rule_preset", {
    target_organization_id: parsed.data.organizationId,
    target_preset_key: parsed.data.presetKey,
    target_account_id: parsed.data.accountId || null,
  });
  if (error) return { error: error.code === "23505" ? "Ce modèle existe déjà dans cette organisation." : "Impossible d’ajouter ce modèle. Vérifiez le compte sélectionné." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  const count = Number(data ?? 0);
  return { success: count > 0 ? "Modèle ajouté aux règles actives. Les correspondances sont proposées sans comptabilisation automatique." : "Ce modèle est déjà présent dans cette organisation ; aucune copie supplémentaire n’a été créée." };
}
