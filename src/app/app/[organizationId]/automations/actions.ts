"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type ApprovalActionState = { success?: string; error?: string };
const uuid = z.string().uuid();

export async function decideAutomationApprovalAction(
  _previous: ApprovalActionState,
  formData: FormData,
): Promise<ApprovalActionState> {
  const organizationId = uuid.safeParse(formData.get("organizationId"));
  const approvalId = uuid.safeParse(formData.get("approvalId"));
  const decision = z.enum(["approve", "reject"]).safeParse(formData.get("decision"));
  const note = z.string().trim().max(500).safeParse(formData.get("note") ?? "");
  if (!organizationId.success || !approvalId.success || !decision.success || !note.success) {
    return { error: "La décision contient des informations invalides." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Votre session n’est plus disponible." };
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour traiter cette demande." };

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId.data)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Cette action est réservée aux responsables actifs de l’organisation." };
  }

  const { error } = await supabase.rpc("decide_automation_approval", {
    target_organization_id: organizationId.data,
    target_approval_id: approvalId.data,
    approve: decision.data === "approve",
    decision_note: note.data || null,
  });
  if (error) {
    if (error.message.includes("no longer pending")) return { error: "Cette demande a déjà été traitée." };
    if (error.message.includes("assigned to another reviewer")) return { error: "Cette demande est attribuée à un autre responsable." };
    if (error.message.includes("expired")) return { error: "Cette demande a expiré." };
    return { error: "La décision n’a pas pu être enregistrée. Actualisez la page et vérifiez les droits." };
  }

  revalidatePath("/app/" + organizationId.data + "/automations");
  revalidatePath("/app/" + organizationId.data + "/automations/approvals");
  revalidatePath("/app/" + organizationId.data + "/notifications");
  return { success: decision.data === "approve" ? "Demande approuvée. L’automatisation peut reprendre." : "Demande rejetée. Les actions suivantes ont été arrêtées." };
}


type RuleEditorState = { success?: string; error?: string };
const catalogEventTypes = [
  "contact.created", "contact.updated", "contact.archived", "document.uploaded",
  "document.version_created", "quote.issued", "quote.accepted", "invoice.issued",
  "invoice.overdue", "credit_note.issued", "payment.recorded", "refund.recorded",
  "expense.submitted", "expense.approved", "expense.rejected", "contract.approval_requested",
  "obligation.due_soon", "obligation.overdue", "contract.completed", "signature.request_created",
  "signature.signer_completed", "signature.declined", "signature.expired", "verification.created",
  "verification.revoked", "subscription.payment_failed", "usage.threshold_reached",
] as const;
const activeEventTypes = [
  "contact.created", "contact.updated", "contact.archived",
  "document.uploaded", "document.version_created",
  "quote.issued", "quote.accepted", "invoice.issued", "invoice.overdue",
  "credit_note.issued", "payment.recorded", "refund.recorded",
  "expense.approved", "contract.approval_requested", "obligation.due_soon", "obligation.overdue", "contract.completed",
] as const;
const activeEventSet = new Set<string>(activeEventTypes);

const conditionInputSchema = z.object({
  field: z.string().trim().min(1).max(160).regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$/),
  operator: z.enum(["exists", "eq", "neq", "contains", "gt", "gte", "lt", "lte", "in"]),
  value: z.string().max(500).optional().default(""),
});
const actionInputSchema = z.object({
  type: z.enum(["create_task", "in_app_notice", "request_approval"]),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).default(""),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  recipient: z.union([z.literal(""), uuid]).default(""),
});

export async function saveAutomationRuleAction(
  _previous: RuleEditorState,
  formData: FormData,
): Promise<RuleEditorState> {
  const organizationId = uuid.safeParse(formData.get("organizationId"));
  const targetRuleId = z.union([z.literal(""), uuid]).safeParse(formData.get("ruleId") ?? "");
  const name = z.string().trim().min(2).max(120).safeParse(formData.get("name"));
  const description = z.string().trim().max(2000).safeParse(formData.get("description") ?? "");
  const eventType = z.enum(catalogEventTypes).safeParse(formData.get("eventType"));
  const publish = formData.get("publish") === "on";
  if (!organizationId.success || !targetRuleId.success || !name.success || !description.success || !eventType.success) {
    return { error: "Vérifiez le nom, l’événement et les informations générales." };
  }
  if (!activeEventSet.has(eventType.data) && !targetRuleId.data) {
    return { error: "Cet événement est catalogué, mais son producteur métier n’est pas encore raccordé." };
  }

  let rawConditions: unknown;
  let rawActions: unknown;
  try {
    rawConditions = JSON.parse(String(formData.get("conditionsJson") ?? "[]"));
    rawActions = JSON.parse(String(formData.get("actionsJson") ?? "[]"));
  } catch {
    return { error: "Les conditions ou les actions ne sont pas dans un format valide." };
  }
  const conditionJoin = z.enum(["and", "or"]).safeParse(formData.get("conditionJoin") ?? "and");
  const conditionNegate = z.enum(["true", "false"]).safeParse(formData.get("conditionNegate") ?? "false");
  const conditions = z.array(conditionInputSchema).max(20).safeParse(rawConditions);
  const actions = z.array(actionInputSchema).min(1).max(10).safeParse(rawActions);
  if (!conditionJoin.success) return { error: "Le mode de combinaison des conditions est invalide." };
  if (!conditionNegate.success) return { error: "Le mode de négation des conditions est invalide." };
  if (!conditions.success) return { error: "Une condition contient un champ, un opérateur ou une valeur invalide." };
  if (!actions.success) return { error: "Ajoutez entre 1 et 10 actions valides, avec un titre de 2 à 160 caractères." };

  const conditionChildren: Record<string, unknown>[] = [];
  for (const condition of conditions.data) {
    if (condition.operator === "exists") {
      conditionChildren.push({ field: condition.field, operator: "exists" });
      continue;
    }
    let value: unknown;
    try { value = JSON.parse(condition.value); } catch { value = condition.value; }
    if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
      return { error: "Chaque condition doit avoir une valeur, sauf l’opérateur « Existe »." };
    }
    if (condition.operator === "in" && !Array.isArray(value)) {
      return { error: "L’opérateur « Appartient à une liste » exige un tableau JSON, par exemple [\"XOF\",\"EUR\"]." };
    }
    if (["gt", "gte", "lt", "lte"].includes(condition.operator) && typeof value !== "number") {
      return { error: "Les comparaisons numériques exigent une valeur numérique." };
    }
    conditionChildren.push({ field: condition.field, operator: condition.operator, value });
  }

  const actionConfigs: Record<string, unknown>[] = [];
  for (const item of actions.data) {
    if (item.type === "in_app_notice") {
      if (item.description.length < 2) return { error: "Chaque notification doit contenir un message d’au moins 2 caractères." };
      actionConfigs.push({ type: item.type, title: item.title, body: item.description, ...(item.recipient ? { user_id: item.recipient } : {}) });
    } else if (item.type === "request_approval") {
      actionConfigs.push({ type: item.type, title: item.title, description: item.description, expires_in_days: 7, ...(item.recipient ? { approver_user_id: item.recipient } : {}) });
    } else {
      actionConfigs.push({ type: item.type, title: item.title, description: item.description, priority: item.priority, timezone: "UTC", ...(item.recipient ? { assignee_id: item.recipient } : {}) });
    }
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return { error: "Votre session n’est plus disponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour enregistrer cette règle." };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId.data).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "La création et la modification des règles sont réservées aux responsables actifs." };
  }

  const { error } = await supabase.rpc("save_automation_rule_version", {
    target_organization_id: organizationId.data,
    target_rule_id: targetRuleId.data || null,
    target_name: name.data,
    target_description: description.data || null,
    target_trigger_config: { event_type: eventType.data },
    target_condition_tree: conditionNegate.data === "true"
      ? { op: "not", children: [{ op: conditionJoin.data, children: conditionChildren }] }
      : { op: conditionJoin.data, children: conditionChildren },
    target_actions: actionConfigs,
    publish_version: publish,
  });
  if (error) return { error: "La règle n’a pas été enregistrée. Vérifiez les paramètres et les droits, puis réessayez." };
  revalidatePath("/app/" + organizationId.data + "/automations");
  revalidatePath("/app/" + organizationId.data + "/automations/new");
  return { success: publish ? "Nouvelle version enregistrée et activée." : "Version enregistrée en brouillon désactivé." };
}

type RecoveryActionState = { success?: string; error?: string };
async function runAutomationRecovery(
  formData: FormData,
  rpcName: "retry_automation_execution" | "retry_automation_dead_letter",
  idField: "executionId" | "eventId",
): Promise<RecoveryActionState> {
  const organizationId = uuid.safeParse(formData.get("organizationId"));
  const targetId = uuid.safeParse(formData.get(idField));
  if (!organizationId.success || !targetId.success) return { error: "Identifiants invalides." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Votre session n’est plus disponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour effectuer cette opération." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId.data)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Cette opération est réservée aux responsables actifs." };
  }

  const args = rpcName === "retry_automation_execution"
    ? { target_organization_id: organizationId.data, target_execution_id: targetId.data }
    : { target_organization_id: organizationId.data, target_event_id: targetId.data };
  const { error } = await supabase.rpc(rpcName, args);
  if (error) {
    if (error.code === "P0002") return { error: "L’élément demandé n’existe plus." };
    if (error.code === "22023") return { error: "Cet élément ne peut plus être relancé dans son état actuel." };
    return { error: "La relance a échoué. Actualisez la page et vérifiez les droits." };
  }
  revalidatePath("/app/" + organizationId.data + "/automations");
  return { success: rpcName === "retry_automation_execution"
    ? "Les actions en échec ont été remises en file."
    : "L’événement a été remis en file de traitement." };
}

export async function retryAutomationExecutionAction(
  _previous: RecoveryActionState, formData: FormData,
): Promise<RecoveryActionState> {
  return runAutomationRecovery(formData, "retry_automation_execution", "executionId");
}

export async function retryAutomationDeadLetterAction(
  _previous: RecoveryActionState, formData: FormData,
): Promise<RecoveryActionState> {
  return runAutomationRecovery(formData, "retry_automation_dead_letter", "eventId");
}
