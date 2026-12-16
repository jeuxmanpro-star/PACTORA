"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface BankReconciliationActionState {
  error?: string;
  success?: string;
  sessionId?: string;
}

const uuid = z.string().uuid();
const date = z.iso.date();
const safeMinor = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);

const sessionSchema = z.object({
  organizationId: uuid,
  accountId: uuid,
  periodStart: date,
  periodEnd: date,
  openingBalanceMinor: safeMinor,
  closingBalanceMinor: safeMinor,
  fileName: z.string().trim().min(1).max(255),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
}).superRefine((value, ctx) => {
  if (value.periodStart > value.periodEnd) {
    ctx.addIssue({ code: "custom", path: ["periodEnd"], message: "La fin de période précède son début." });
  }
});

async function authenticatedClient() {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth.user) return { supabase: null, userId: null };
  return { supabase, userId: auth.user.id };
}

function rpcErrorMessage(code?: string): string {
  if (code === "42501" || code === "28000") return "Accès refusé. Une session active et un rôle gestionnaire sont requis.";
  if (code === "23505") return "Ce fichier a déjà été importé pour ce compte bancaire.";
  if (code === "23514" || code === "22023") return "Les données ne respectent pas les règles du rapprochement. Vérifiez le compte, la période, les montants et les lignes.";
  if (code === "P0002") return "Le rapprochement, la ligne ou le mouvement demandé est introuvable.";
  return "L’opération n’a pas abouti. Vérifiez les données et les migrations de rapprochement bancaire.";
}

export async function createBankReconciliationSessionAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  const openingRaw = formData.get("openingBalanceMinor");
  const closingRaw = formData.get("closingBalanceMinor");
  const parsed = sessionSchema.safeParse({
    organizationId: formData.get("organizationId"),
    accountId: formData.get("accountId"),
    periodStart: formData.get("periodStart"),
    periodEnd: formData.get("periodEnd"),
    openingBalanceMinor: typeof openingRaw === "string" && openingRaw.trim() !== "" ? Number(openingRaw) : Number.NaN,
    closingBalanceMinor: typeof closingRaw === "string" && closingRaw.trim() !== "" ? Number(closingRaw) : Number.NaN,
    fileName: formData.get("fileName"),
    checksumSha256: formData.get("checksumSha256"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Informations du relevé invalides." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("create_bank_reconciliation_session", {
    target_organization_id: parsed.data.organizationId,
    target_account_id: parsed.data.accountId,
    target_period_start: parsed.data.periodStart,
    target_period_end: parsed.data.periodEnd,
    target_opening_balance_minor: parsed.data.openingBalanceMinor,
    target_closing_balance_minor: parsed.data.closingBalanceMinor,
    target_file_name: parsed.data.fileName,
    target_file_checksum_sha256: parsed.data.checksumSha256,
  });
  if (error || typeof data !== "string") return { error: rpcErrorMessage(error?.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Dossier de rapprochement créé. Importez maintenant les lignes du relevé.", sessionId: data };
}

const importSchema = z.object({
  organizationId: uuid,
  sessionId: uuid,
  lines: z.array(z.object({
    date,
    amount_minor: safeMinor.refine(value => value !== 0, "Un mouvement ne peut pas être nul."),
    description: z.string().max(2000),
    reference: z.string().max(500).nullable(),
  })).min(1).max(10000),
});

export async function importBankStatementLinesAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  let lines: unknown;
  try { lines = JSON.parse(String(formData.get("lines") ?? "null")); }
  catch { return { error: "Les lignes du relevé sont illisibles." }; }

  const parsed = importSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sessionId: formData.get("sessionId"),
    lines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Lignes du relevé invalides." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("import_bank_statement_lines", {
    target_organization_id: parsed.data.organizationId,
    target_session_id: parsed.data.sessionId,
    target_lines: parsed.data.lines,
  });
  if (error || typeof data !== "number") return { error: rpcErrorMessage(error?.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: `${data} ligne(s) du relevé importée(s). Aucune écriture de trésorerie n’a été créée.`, sessionId: parsed.data.sessionId };
}

const matchSchema = z.object({
  organizationId: uuid,
  sessionId: uuid,
  statementLineId: uuid,
  movementType: z.enum(["sales_payment", "sales_refund", "expense_payment", "cash_transfer"]),
  movementId: uuid,
});

export async function matchBankStatementLineAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  const parsed = matchSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sessionId: formData.get("sessionId"),
    statementLineId: formData.get("statementLineId"),
    movementType: formData.get("movementType"),
    movementId: formData.get("movementId"),
  });
  if (!parsed.success) return { error: "Sélection de rapprochement invalide." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("match_bank_statement_line", {
    target_organization_id: parsed.data.organizationId,
    target_session_id: parsed.data.sessionId,
    target_statement_line_id: parsed.data.statementLineId,
    target_movement_type: parsed.data.movementType,
    target_movement_id: parsed.data.movementId,
  });
  if (error) return { error: rpcErrorMessage(error.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Correspondance enregistrée entre la ligne bancaire et le mouvement existant." };
}

const lifecycleSchema = z.object({ organizationId: uuid, sessionId: uuid });

export async function finalizeBankReconciliationAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  const parsed = lifecycleSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sessionId: formData.get("sessionId"),
  });
  if (!parsed.success) return { error: "Dossier de rapprochement invalide." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("finalize_bank_reconciliation", {
    target_organization_id: parsed.data.organizationId,
    target_session_id: parsed.data.sessionId,
  });
  if (error) return { error: rpcErrorMessage(error.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Rapprochement finalisé. Le dossier bancaire est désormais historique." };
}

const voidSchema = lifecycleSchema.extend({ reason: z.string().trim().min(5).max(500) });

export async function voidBankReconciliationAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  const parsed = voidSchema.safeParse({
    organizationId: formData.get("organizationId"),
    sessionId: formData.get("sessionId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Motif d’annulation invalide." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("void_bank_reconciliation", {
    target_organization_id: parsed.data.organizationId,
    target_session_id: parsed.data.sessionId,
    target_reason: parsed.data.reason,
  });
  if (error) return { error: rpcErrorMessage(error.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Dossier annulé avec motif. Les pièces importées sont conservées dans l’historique." };
}

export async function unmatchBankStatementLineAction(
  _previous: BankReconciliationActionState,
  formData: FormData,
): Promise<BankReconciliationActionState> {
  const parsed = z.object({ organizationId: uuid, matchId: uuid }).safeParse({
    organizationId: formData.get("organizationId"),
    matchId: formData.get("matchId"),
  });
  if (!parsed.success) return { error: "Correspondance invalide." };

  const { supabase } = await authenticatedClient();
  if (!supabase) return { error: "Session expirée. Reconnectez-vous." };

  const { error } = await supabase.rpc("unmatch_bank_statement_line", {
    target_organization_id: parsed.data.organizationId,
    target_match_id: parsed.data.matchId,
  });
  if (error) return { error: rpcErrorMessage(error.code) };

  revalidatePath(`/app/${parsed.data.organizationId}/cash`);
  return { success: "Correspondance retirée. La ligne bancaire et le mouvement financier restent inchangés." };
}
