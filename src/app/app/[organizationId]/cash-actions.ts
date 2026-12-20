"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const accountSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  accountType: z.enum(["cash", "bank", "mobile_money", "card_clearing", "other"]),
  currency: z.string().regex(/^[A-Z]{3}$/),
  openingBalanceMinor: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  openingBalanceDate: z.iso.date(),
});
const transferSchema = z.object({
  organizationId: z.string().uuid(),
  sourceAccountId: z.string().uuid(),
  destinationAccountId: z.string().uuid(),
  amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  currency: z.string().regex(/^[A-Z]{3}$/),
  transferDate: z.iso.date(),
  reference: z.string().trim().max(160).nullable(),
  notes: z.string().trim().max(2000).nullable(),
});

export type CashActionState = { error?: string; success?: string; accountId?: string; transferId?: string; attributionId?: string };

async function getClient() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

export async function createCashAccountAction(_previous: CashActionState, formData: FormData): Promise<CashActionState> {
  const parsed = accountSchema.safeParse({
    organizationId: formData.get("organizationId"),
    name: formData.get("name"),
    accountType: formData.get("accountType"),
    currency: formData.get("currency"),
    openingBalanceMinor: Number(formData.get("openingBalanceMinor")),
    openingBalanceDate: formData.get("openingBalanceDate"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du compte." };
  let context;
  try { context = await getClient(); } catch { return { error: "Le service de données est indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await context.supabase.rpc("create_cash_account", {
    target_organization_id: parsed.data.organizationId,
    target_name: parsed.data.name,
    target_account_type: parsed.data.accountType,
    target_currency: parsed.data.currency,
    target_opening_balance_minor: parsed.data.openingBalanceMinor,
    target_opening_balance_date: parsed.data.openingBalanceDate,
  });
  if (error) {
    if (error.code === "42501") return { error: "La création des comptes est réservée aux responsables." };
    if (error.code === "23505") return { error: "Un compte de même nom existe déjà dans cette devise." };
    if (error.code === "22023") return { error: "Les informations du compte ou la date du solde initial sont invalides." };
    return { error: "Le compte n'a pas pu être créé." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Compte créé. Son solde sera calculé à partir du solde initial et des mouvements affectés.", accountId: String(data) };
}

export async function createCashTransferAction(_previous: CashActionState, formData: FormData): Promise<CashActionState> {
  const parsed = transferSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sourceAccountId: formData.get("sourceAccountId"),
    destinationAccountId: formData.get("destinationAccountId"),
    amountMinor: Number(formData.get("amountMinor")),
    currency: formData.get("currency"),
    transferDate: formData.get("transferDate"),
    reference: formData.get("reference") || null,
    notes: formData.get("notes") || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du transfert." };
  if (parsed.data.sourceAccountId === parsed.data.destinationAccountId) return { error: "Choisissez deux comptes différents." };
  let context;
  try { context = await getClient(); } catch { return { error: "Le service de données est indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await context.supabase.rpc("create_cash_transfer", {
    target_organization_id: parsed.data.organizationId,
    target_source_account_id: parsed.data.sourceAccountId,
    target_destination_account_id: parsed.data.destinationAccountId,
    target_amount_minor: parsed.data.amountMinor,
    target_currency: parsed.data.currency,
    target_transfer_date: parsed.data.transferDate,
    target_reference: parsed.data.reference,
    target_notes: parsed.data.notes,
  });
  if (error) {
    if (error.code === "42501") return { error: "Le transfert est réservé aux responsables." };
    if (error.code === "23514") return { error: "Transfert refusé : vérifiez les comptes actifs, la devise et la date." };
    return { error: "Le transfert n'a pas pu être enregistré." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Transfert enregistré. Les deux soldes ont été recalculés à partir du journal.", transferId: String(data) };
}

export async function archiveCashAccountAction(_previous: CashActionState, formData: FormData): Promise<CashActionState> {
  const parsed = z.object({ organizationId: z.string().uuid(), accountId: z.string().uuid() }).safeParse({
    organizationId: formData.get("organizationId"), accountId: formData.get("accountId"),
  });
  if (!parsed.success) return { error: "Référence de compte invalide." };
  let context;
  try { context = await getClient(); } catch { return { error: "Le service de données est indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("archive_cash_account", {
    target_organization_id: parsed.data.organizationId,
    target_account_id: parsed.data.accountId,
  });
  if (error) return { error: error.code === "42501" ? "L'archivage est réservé aux responsables." : "Le compte n'a pas pu être archivé." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Compte archivé. Son historique et son solde restent consultables." };
}


const historicalAttributionSchema = z.object({
  organizationId: z.string().uuid(),
  sourceType: z.enum(["sales_payment", "sales_refund", "expense_payment"]),
  sourceId: z.string().uuid(),
  accountId: z.string().uuid(),
});

export async function attributeHistoricalCashMovementAction(
  _previous: CashActionState,
  formData: FormData,
): Promise<CashActionState> {
  const parsed = historicalAttributionSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sourceType: formData.get("sourceType"),
    sourceId: formData.get("sourceId"),
    accountId: formData.get("accountId"),
  });
  if (!parsed.success) return { error: "Sélectionnez un compte valide pour ce mouvement." };

  let context;
  try { context = await getClient(); } catch { return { error: "Le service de données est indisponible." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await context.supabase.rpc("attribute_historical_cash_movement", {
    target_organization_id: parsed.data.organizationId,
    target_source_type: parsed.data.sourceType,
    target_source_id: parsed.data.sourceId,
    target_account_id: parsed.data.accountId,
  });
  if (error) {
    if (error.code === "42501") return { error: "Le rapprochement des mouvements historiques est réservé aux responsables." };
    if (error.code === "23505") return { error: "Ce mouvement a déjà été rapproché. Actualisez la page." };
    if (error.code === "23514") return { error: "Rapprochement refusé : vérifiez la devise, le compte actif et la date d’ouverture." };
    if (error.code === "P0002") return { error: "Le mouvement n’existe plus ou n’appartient pas à cet espace." };
    return { error: "Le mouvement n’a pas pu être rapproché." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Mouvement historique rapproché. Le journal d’origine reste inchangé.", attributionId: String(data) };
}
