"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function context(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) return null;
  return supabase;
}

export type ReconciliationActionState = { error?: string; success?: string };

export async function openReconciliationAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), accountId: z.string().uuid(),
    periodStart: z.iso.date(), periodEnd: z.iso.date(),
    openingBalanceMinor: z.coerce.number().int().safe(), closingBalanceMinor: z.coerce.number().int().safe(),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Vérifiez le compte, la période, la devise et les soldes du relevé." };
  if (parsed.data.periodStart > parsed.data.periodEnd) return { error: "La date de début doit précéder la date de fin." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis. Reconnectez-vous si nécessaire." };
  const { error } = await supabase.rpc("create_cash_reconciliation", {
    target_organization_id: parsed.data.organizationId, target_account_id: parsed.data.accountId,
    target_period_start: parsed.data.periodStart, target_period_end: parsed.data.periodEnd,
    target_opening_balance_minor: parsed.data.openingBalanceMinor,
    target_closing_balance_minor: parsed.data.closingBalanceMinor, target_currency: parsed.data.currency,
  });
  if (error) return { error: error.code === "23P01" ? "Cette période chevauche déjà un rapprochement clôturé." : error.code === "23514" ? "Le compte, la devise ou les soldes ne sont pas cohérents." : "Impossible d’ouvrir le rapprochement." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Session de rapprochement ouverte." };
}

export async function addReconciliationLineAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), reconciliationId: z.string().uuid(),
    transactionDate: z.iso.date(), description: z.string().trim().min(1).max(500),
    externalReference: z.string().trim().max(160).optional(),
    direction: z.enum(["in", "out"]), amountMinor: z.coerce.number().int().positive().safe(),
    currency: z.string().regex(/^[A-Z]{3}$/),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Vérifiez la date, le libellé, le sens et le montant." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("add_cash_reconciliation_line", {
    target_organization_id: parsed.data.organizationId,
    target_reconciliation_id: parsed.data.reconciliationId,
    target_transaction_date: parsed.data.transactionDate,
    target_description: parsed.data.description,
    target_external_reference: parsed.data.externalReference || null,
    target_direction: parsed.data.direction, target_amount_minor: parsed.data.amountMinor,
    target_currency: parsed.data.currency, target_source_line_key: null,
  });
  if (error) return { error: error.code === "23505" ? "Cette référence de relevé existe déjà dans cette session." : "La ligne n’a pas pu être ajoutée. Vérifiez sa période et sa devise." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Ligne de relevé ajoutée sans créer de mouvement comptable." };
}

export async function matchReconciliationLineAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), lineId: z.string().uuid(),
    movementKey: z.string().min(3).max(220),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Sélectionnez un mouvement existant valide." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const [sourceType, movementId] = parsed.data.movementKey.split("|");
  if (!["sales_payment", "sales_refund", "expense_payment", "cash_transfer", "supplier_credit_note_cash_refund"].includes(sourceType) || !z.string().uuid().safeParse(movementId).success) return { error: "Mouvement sélectionné invalide." };
  const { error } = await supabase.rpc("match_cash_reconciliation_line", {
    target_organization_id: parsed.data.organizationId, target_line_id: parsed.data.lineId,
    target_source_type: sourceType, target_movement_id: movementId,
  });
  if (error) return { error: error.code === "23505" ? "Ce mouvement ou cette ligne est déjà rapproché." : "Correspondance refusée : vérifiez date, compte, devise, sens et montant." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Ligne rapprochée avec un mouvement réel." };
}

export async function closeReconciliationAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({ organizationId: z.string().uuid(), reconciliationId: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Référence de rapprochement invalide." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("close_cash_reconciliation", {
    target_organization_id: parsed.data.organizationId, target_reconciliation_id: parsed.data.reconciliationId,
  });
  if (error) return { error: error.code === "23514" ? "Clôture bloquée : lignes non rapprochées, relevé incohérent ou écart de solde." : "La clôture n’a pas pu être effectuée." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Rapprochement clôturé. L’historique est conservé." };
}


export async function importReconciliationCsvAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    reconciliationId: z.string().uuid(),
    rowsJson: z.string().min(2).max(2_000_000),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Fichier de relevé invalide ou trop volumineux." };
  let rows: unknown;
  try { rows = JSON.parse(parsed.data.rowsJson); } catch { return { error: "Le contenu du relevé n’a pas pu être interprété." }; }
  const validated = z.array(z.object({
    transaction_date: z.iso.date(),
    description: z.string().trim().min(1).max(500),
    external_reference: z.string().trim().max(160).nullable(),
    direction: z.enum(["in", "out"]),
    amount_minor: z.string().regex(/^[1-9][0-9]{0,18}$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    source_line_key: z.string().min(1).max(160),
  })).min(1).max(2000).safeParse(rows);
  if (!validated.success) return { error: "Certaines lignes du relevé sont invalides. Corrigez l’aperçu avant l’import." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { data, error } = await supabase.rpc("import_cash_reconciliation_lines", {
    target_organization_id: parsed.data.organizationId,
    target_reconciliation_id: parsed.data.reconciliationId,
    target_lines: validated.data,
  });
  if (error) return {
    error: error.code === "23505"
      ? "Import refusé : une référence ou une ligne existe déjà dans ce relevé."
      : error.code === "22023"
        ? "Import refusé : une ligne contient une date, un montant ou une devise invalide."
        : "Import annulé intégralement. Vérifiez que le relevé est ouvert et réessayez.",
  };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: `${Number(data) || validated.data.length} ligne(s) importée(s). Aucun mouvement de trésorerie n’a été créé.` };
}


export async function openReconciliationDiscrepancyAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), reconciliationId: z.string().uuid(),
    lineId: z.string().uuid().optional(), category: z.enum(["amount_difference","date_difference","unknown_movement","bank_fee","duplicate","other"]),
    title: z.string().trim().min(3).max(180), details: z.string().trim().min(3).max(2000),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Décrivez l’écart et choisissez sa catégorie." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("open_cash_reconciliation_discrepancy", {
    target_organization_id: parsed.data.organizationId, target_reconciliation_id: parsed.data.reconciliationId,
    target_line_id: parsed.data.lineId || null, target_category: parsed.data.category,
    target_title: parsed.data.title, target_details: parsed.data.details,
  });
  if (error) return { error: error.code === "55000" ? "Cette session est clôturée et ne peut plus être modifiée." : "L’écart n’a pas pu être enregistré." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Écart enregistré dans le registre d’investigation." };
}

export async function resolveReconciliationDiscrepancyAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), discrepancyId: z.string().uuid(),
    status: z.enum(["resolved","dismissed"]), resolutionNote: z.string().trim().min(3).max(2000),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Une note de résolution ou de classement est obligatoire." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("resolve_cash_reconciliation_discrepancy", {
    target_organization_id: parsed.data.organizationId, target_discrepancy_id: parsed.data.discrepancyId,
    target_status: parsed.data.status, target_resolution_note: parsed.data.resolutionNote,
  });
  if (error) return { error: error.code === "55000" ? "Cet écart est déjà traité ou la session est clôturée." : "La résolution n’a pas pu être enregistrée." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: parsed.data.status === "resolved" ? "Résolution documentée." : "Écart classé sans écriture financière." };
}


export async function attachReconciliationDocumentAction(_previous: ReconciliationActionState, formData: FormData): Promise<ReconciliationActionState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), reconciliationId: z.string().uuid(),
    lineId: z.string().uuid().optional(), documentVersionId: z.string().uuid(),
    label: z.string().trim().min(2).max(180),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Sélectionnez un document privé et indiquez son rôle dans le rapprochement." };
  let supabase;
  try { supabase = await context(parsed.data.organizationId); } catch { return { error: "Service indisponible." }; }
  if (!supabase) return { error: "Accès responsable requis." };
  const { error } = await supabase.rpc("attach_cash_reconciliation_document", {
    target_organization_id: parsed.data.organizationId, target_reconciliation_id: parsed.data.reconciliationId,
    target_line_id: parsed.data.lineId || null, target_document_version_id: parsed.data.documentVersionId,
    target_label: parsed.data.label,
  });
  if (error) return { error: error.code === "23505" ? "Ce document est déjà associé à cette partie du rapprochement." : "Document refusé : vérifiez qu’il est actif et appartient à cette organisation." };
  revalidatePath(`/app/${parsed.data.organizationId}/cash/reconciliation`);
  return { success: "Justificatif privé associé au rapprochement." };
}
