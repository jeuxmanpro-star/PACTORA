"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { currencyFractionDigits } from "@/lib/money";

const createSchema = z.object({
  organizationId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  counterpartyName: z.string().trim().min(2).max(180),
  contractType: z.enum(["service","sale","purchase","employment","partnership","lease","other"]),
  currency: z.string().regex(/^[A-Z]{3}$/),
  valueMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  startDate: z.iso.date().nullable(),
  endDate: z.iso.date().nullable(),
  notes: z.string().max(5000).nullable(),
  obligationTitle: z.string().trim().max(180).nullable(),
  obligationDueDate: z.iso.date().nullable(),
}).superRefine((value, ctx) => {
  if (value.startDate && value.endDate && value.endDate < value.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "La date de fin doit suivre la date de début." });
  }
  if (value.obligationDueDate && !value.obligationTitle) {
    ctx.addIssue({ code: "custom", path: ["obligationTitle"], message: "Ajoutez un intitulé à l'échéance." });
  }
});
export type ContractActionState = { error?: string; success?: string };

async function getContext() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

export async function createContractAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const rawValue = String(formData.get("value") ?? "").trim();
  const currency = String(formData.get("currency") ?? "XOF");
  let digits: number;
  try { digits = currencyFractionDigits(currency); }
  catch { return { error: "La devise de l’organisation n’est pas une devise ISO 4217 valide." }; }
  const amountPattern = digits === 0 ? /^\d+$/ : /^\d+(?:[.,]\d{1,2})?$/;
  let valueMinor: number | null = null;
  if (rawValue) {
    if (!amountPattern.test(rawValue)) return { error: "Le montant du contrat est invalide." };
    const normalized = rawValue.replace(",", ".");
    const [whole, fraction = ""] = normalized.split(".");
    const minor = BigInt(whole) * (10n ** BigInt(digits)) + BigInt((fraction + "0".repeat(digits)).slice(0,digits) || "0");
    if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return { error: "Le montant dépasse la limite autorisée." };
    valueMinor = Number(minor);
  }
  const parsed = createSchema.safeParse({
    organizationId: formData.get("organizationId"), title: formData.get("title"),
    counterpartyName: formData.get("counterpartyName"), contractType: formData.get("contractType"),
    currency, valueMinor, startDate: formData.get("startDate") || null,
    endDate: formData.get("endDate") || null, notes: formData.get("notes") || null,
    obligationTitle: formData.get("obligationTitle") || null,
    obligationDueDate: formData.get("obligationDueDate") || null,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du contrat." };
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const obligations = parsed.data.obligationTitle ? [{
    title: parsed.data.obligationTitle, obligation_type: "deliverable",
    due_date: parsed.data.obligationDueDate,
  }] : [];
  const { error } = await context.supabase.rpc("create_contract_with_obligations", {
    target_organization_id: parsed.data.organizationId,
    target_title: parsed.data.title,
    target_counterparty_name: parsed.data.counterpartyName,
    target_contract_type: parsed.data.contractType,
    target_currency: parsed.data.currency,
    target_value_minor: parsed.data.valueMinor,
    target_start_date: parsed.data.startDate,
    target_end_date: parsed.data.endDate,
    target_owner_user_id: context.user.id,
    target_notes: parsed.data.notes,
    target_obligations: obligations,
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de créer un contrat." };
    return { error: "Le contrat n'a pas pu être enregistré. Vérifiez les dates et les informations saisies." };
  }
  revalidatePath("/app/" + parsed.data.organizationId + "/contracts");
  return { success: "Contrat créé. Son numéro a été attribué automatiquement." };
}

export async function changeContractStatusAction(formData: FormData): Promise<void> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const contractId = z.string().uuid().safeParse(formData.get("contractId"));
  const status = z.enum(["active","completed","terminated","archived"]).safeParse(formData.get("status"));
  if (!organizationId.success || !contractId.success || !status.success) return;
  const context = await getContext();
  if (!context) return;
  const { error } = await context.supabase.rpc("change_contract_status", {
    target_organization_id: organizationId.data,
    target_contract_id: contractId.data,
    target_status: status.data,
  });
  if (!error) revalidatePath("/app/" + organizationId.data + "/contracts");
}

export async function changeContractObligationStatusAction(formData: FormData): Promise<void> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const obligationId = z.string().uuid().safeParse(formData.get("obligationId"));
  const status = z.enum(["open","in_progress","fulfilled","waived","cancelled"]).safeParse(formData.get("status"));
  if (!organizationId.success || !obligationId.success || !status.success) return;
  const context = await getContext();
  if (!context) return;
  const { error } = await context.supabase.rpc("change_contract_obligation_status", {
    target_organization_id: organizationId.data,
    target_obligation_id: obligationId.data,
    target_status: status.data,
  });
  if (!error) revalidatePath("/app/" + organizationId.data + "/contracts");
}

export async function addContractEvidenceAction(formData: FormData): Promise<void> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const contractId = z.string().uuid().safeParse(formData.get("contractId"));
  const obligationId = z.string().uuid().or(z.literal("")).safeParse(formData.get("obligationId"));
  const type = z.enum(["note","url","document_reference"]).safeParse(formData.get("evidenceType"));
  const label = z.string().trim().min(2).max(180).safeParse(formData.get("label"));
  const reference = z.string().trim().min(1).max(2048).safeParse(formData.get("reference"));
  if (!organizationId.success || !contractId.success || !obligationId.success || !type.success || !label.success || !reference.success) return;
  const context = await getContext();
  if (!context) return;
  const { error } = await context.supabase.rpc("add_contract_evidence", {
    target_organization_id: organizationId.data,
    target_contract_id: contractId.data,
    target_obligation_id: obligationId.data || null,
    target_evidence_type: type.data,
    target_label: label.data,
    target_reference: reference.data,
  });
  if (!error) revalidatePath("/app/" + organizationId.data + "/contracts");
}
