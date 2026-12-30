"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { dispatchOrganizationAutomationEvent } from "@/lib/automations/dispatch-event";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseMinorAmount } from "@/lib/money";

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

async function dispatchContractAutomation(input: { organizationId: string; eventType: string; payload: Record<string, unknown> }) {
  try {
    await dispatchOrganizationAutomationEvent({ ...input, eventId: randomUUID() });
  } catch (error) {
    console.error("Contract action succeeded but automation dispatch failed:", input.eventType, error);
  }
}

function revalidateContractWorkspace(organizationId:string){
  revalidatePath("/app/"+organizationId+"/contracts");
  revalidatePath("/app/[organizationId]/contracts/[contractId]","page");
}

async function getContext() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? { supabase, user: data.user } : null;
}

export async function createContractAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const rawValue = String(formData.get("value") ?? "").trim();
  const currency = String(formData.get("currency") ?? "XOF");
  let valueMinor: number | null = null;
  if (rawValue) {
    let minor: bigint | null;
    try { minor = parseMinorAmount(rawValue, currency); }
    catch { return { error: "La devise de l’organisation n’est pas une devise ISO 4217 valide." }; }
    if (minor === null) return { error: "Le montant du contrat est invalide pour la précision de cette devise." };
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
  const { data: contractId, error } = await context.supabase.rpc("create_contract_with_obligations", {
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
  if (typeof contractId === "string") {
    await dispatchContractAutomation({
      organizationId: parsed.data.organizationId, eventType: "contract.updated",
      payload: {
        contractId, status: "draft", contractType: parsed.data.contractType,
        currency: parsed.data.currency, valueMinor: parsed.data.valueMinor,
        startDate: parsed.data.startDate, endDate: parsed.data.endDate,
      },
    });
  }
  revalidateContractWorkspace(parsed.data.organizationId);
  return { success: "Contrat créé. Son numéro a été attribué automatiquement." };
}

export async function changeContractStatusAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const contractId = z.string().uuid().safeParse(formData.get("contractId"));
  const status = z.enum(["active","completed","terminated","archived"]).safeParse(formData.get("status"));
  if (!organizationId.success || !contractId.success || !status.success) return { error: "Référence ou statut de contrat invalide." };
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("change_contract_status", { target_organization_id: organizationId.data, target_contract_id: contractId.data, target_status: status.data });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de modifier ce contrat." };
    if (error.code === "23514") return { error: status.data === "completed" ? "Clôture impossible : traitez d'abord toutes les obligations ouvertes." : "Cette transition de statut n'est pas autorisée." };
    return { error: "Le statut du contrat n'a pas été modifié." };
  }
  await dispatchContractAutomation({
    organizationId: organizationId.data, eventType: "contract.updated",
    payload: { contractId: contractId.data, status: status.data },
  });
  revalidateContractWorkspace(organizationId.data);
  return { success: "Statut du contrat mis à jour." };
}
export async function changeContractObligationStatusAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const obligationId = z.string().uuid().safeParse(formData.get("obligationId"));
  const status = z.enum(["open","in_progress","fulfilled","waived","cancelled"]).safeParse(formData.get("status"));
  if (!organizationId.success || !obligationId.success || !status.success) return { error: "Référence ou statut d'obligation invalide." };
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("change_contract_obligation_status", { target_organization_id: organizationId.data, target_obligation_id: obligationId.data, target_status: status.data });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de modifier cette obligation." };
    if (error.code === "23514") return { error: "Cette obligation ou son contrat est déjà clôturé." };
    return { error: "Le statut de l'obligation n'a pas été modifié." };
  }
  await dispatchContractAutomation({
    organizationId: organizationId.data, eventType: "contract.updated",
    payload: { obligationId: obligationId.data, obligationStatus: status.data },
  });
  revalidateContractWorkspace(organizationId.data);
  return { success: "Statut de l'obligation mis à jour." };
}
export async function addContractEvidenceAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const contractId = z.string().uuid().safeParse(formData.get("contractId"));
  const obligationId = z.string().uuid().or(z.literal("")).safeParse(formData.get("obligationId"));
  const type = z.enum(["note","url","document_reference"]).safeParse(formData.get("evidenceType"));
  const label = z.string().trim().min(2).max(180).safeParse(formData.get("label"));
  const referenceInput = z.string().trim().min(1).max(2048).safeParse(formData.get("reference"));
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  if (!organizationId.success || !contractId.success || !obligationId.success || !type.success || !label.success) return { error: "Vérifiez le type et l'intitulé de la preuve." };
  if (type.data === "document_reference" && !documentId.success) return { error: "Sélectionnez un document privé existant." };
  if (type.data !== "document_reference" && !referenceInput.success) return { error: "Saisissez le contenu de la preuve." };
  let reference: string;
  if (type.data === "document_reference") {
    if (!documentId.success) return { error: "Sélectionnez un document privé existant." };
    reference = documentId.data;
  } else {
    if (!referenceInput.success) return { error: "Saisissez le contenu de la preuve." };
    reference = referenceInput.data;
  }
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("add_contract_evidence", { target_organization_id: organizationId.data, target_contract_id: contractId.data, target_obligation_id: obligationId.data || null, target_evidence_type: type.data, target_label: label.data, target_reference: reference });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas d'ajouter une preuve." };
    if (error.code === "22023") return { error: "Référence invalide. Un lien doit commencer par http:// ou https://." };
    if (error.code === "23503") return { error: "Le document ou l'obligation sélectionnée n'appartient pas à cet espace ou n'est plus disponible." };
    return { error: "La preuve n'a pas pu être ajoutée." };
  }
  revalidateContractWorkspace(organizationId.data);
  return { success: "Élément de preuve ajouté au dossier." };
}


export async function requestContractApprovalAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const contractId = z.string().uuid().safeParse(formData.get("contractId"));
  const note = z.string().trim().max(2000).safeParse(formData.get("requestNote") ?? "");
  if (!organizationId.success || !contractId.success || !note.success) {
    return { error: "Vérifiez les informations de la demande." };
  }
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("request_contract_approval", {
    target_organization_id: organizationId.data,
    target_contract_id: contractId.data,
    target_request_note: note.data || null,
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de soumettre ce contrat." };
    if (error.code === "55000") return { error: "Aucun propriétaire ou administrateur distinct n’est disponible pour examiner cette demande." };
    if (error.code === "23505") return { error: "Une demande d’approbation est déjà en attente." };
    return { error: "La demande d’approbation n’a pas pu être enregistrée." };
  }
  revalidateContractWorkspace(organizationId.data);
  return { success: "Demande transmise à un propriétaire ou administrateur distinct." };
}

export async function decideContractApprovalAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const approvalId = z.string().uuid().safeParse(formData.get("approvalId"));
  const decision = z.enum(["approved", "rejected"]).safeParse(formData.get("decision"));
  const note = z.string().trim().max(2000).safeParse(formData.get("decisionNote") ?? "");
  if (!organizationId.success || !approvalId.success || !decision.success || !note.success) {
    return { error: "Vérifiez la décision et le commentaire." };
  }
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("decide_contract_approval", {
    target_organization_id: organizationId.data,
    target_approval_id: approvalId.data,
    target_decision: decision.data,
    target_decision_note: note.data || null,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seul un propriétaire ou administrateur distinct du demandeur peut décider." };
    return { error: "La décision n’a pas pu être enregistrée. Vérifiez que la demande est toujours en attente." };
  }
  revalidateContractWorkspace(organizationId.data);
  return { success: decision.data === "approved" ? "Contrat approuvé et activé." : "Contrat refusé ; il reste en brouillon." };
}

export async function cancelContractApprovalAction(_previous: ContractActionState, formData: FormData): Promise<ContractActionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const approvalId = z.string().uuid().safeParse(formData.get("approvalId"));
  if (!organizationId.success || !approvalId.success) {
    return { error: "Référence de demande invalide." };
  }
  let context;
  try { context = await getContext(); } catch { return { error: "Service indisponible. Réessayez." }; }
  if (!context) return { error: "Session expirée. Reconnectez-vous." };
  const { error } = await context.supabase.rpc("cancel_contract_approval_request", {
    target_organization_id: organizationId.data,
    target_approval_id: approvalId.data,
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas de retirer cette demande." };
    if (error.code === "23514") return { error: "Cette demande n’est plus en attente." };
    return { error: "La demande d’approbation n’a pas pu être retirée." };
  }
  revalidateContractWorkspace(organizationId.data);
  return { success: "Demande d’approbation retirée." };
}
