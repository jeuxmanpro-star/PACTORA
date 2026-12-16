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
const eventTypes = [
  "contact.created", "contact.updated", "contact.archived", "document.uploaded",
  "document.version_created", "quote.issued", "quote.accepted", "invoice.issued",
  "invoice.overdue", "credit_note.issued", "payment.recorded", "refund.recorded",
  "expense.submitted", "expense.approved", "expense.rejected", "contract.approval_requested",
  "obligation.due_soon", "obligation.overdue", "contract.completed", "signature.request_created",
  "signature.signer_completed", "signature.declined", "signature.expired",
  "verification.created", "verification.revoked", "subscription.payment_failed", "usage.threshold_reached",
] as const;

export async function saveAutomationRuleAction(
  _previous: RuleEditorState,
  formData: FormData,
): Promise<RuleEditorState> {
  const organizationId = uuid.safeParse(formData.get("organizationId"));
  const name = z.string().trim().min(2).max(120).safeParse(formData.get("name"));
  const description = z.string().trim().max(2000).safeParse(formData.get("description") ?? "");
  const eventType = z.enum(eventTypes).safeParse(formData.get("eventType"));
  const actionType = z.enum(["create_task", "in_app_notice", "request_approval"]).safeParse(formData.get("actionType"));
  const publish = formData.get("publish") === "on";
  if (!organizationId.success || !name.success || !description.success || !eventType.success || !actionType.success) {
    return { error: "Vérifiez le nom, l’événement et le type d’action sélectionnés." };
  }

  const field = z.string().trim().max(160).refine((value) => value === "" || /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,3}$/.test(value)).safeParse(formData.get("conditionField") ?? "");
  const operator = z.enum(["exists", "eq", "neq", "contains", "gt", "gte", "lt", "lte", "in"]).safeParse(formData.get("conditionOperator"));
  const rawValue = z.string().max(500).safeParse(formData.get("conditionValue") ?? "");
  if (!field.success || !operator.success || !rawValue.success) return { error: "La condition contient des informations invalides." };

  const conditionTree = !field.data
    ? { op: "and", children: [] }
    : (() => {
        if (operator.data === "exists") return { op: "and", children: [{ field: field.data, operator: "exists" }] };
        let value: unknown;
        try { value = JSON.parse(rawValue.data); } catch { value = rawValue.data; }
        if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return null;
        if (operator.data === "in" && !Array.isArray(value)) return null;
        if (["gt", "gte", "lt", "lte"].includes(operator.data) && typeof value !== "number") return null;
        return { op: "and", children: [{ field: field.data, operator: operator.data, value }] };
      })();
  if (!conditionTree) return { error: "La valeur de condition est invalide pour cet opérateur. Pour « dans », fournissez un tableau JSON." };

  const actionTitle = z.string().trim().min(2).max(160).safeParse(formData.get("actionTitle"));
  const actionDescription = z.string().trim().max(1000).safeParse(formData.get("actionDescription") ?? "");
  const priority = z.enum(["low", "normal", "high", "urgent"]).safeParse(formData.get("priority") ?? "normal");
  const recipient = z.union([z.literal(""), uuid]).safeParse(formData.get("recipient") ?? "");
  if (!actionTitle.success || !actionDescription.success || !priority.success || !recipient.success) {
    return { error: "Les paramètres de l’action sont invalides." };
  }

  let actionConfig: Record<string, unknown>;
  if (actionType.data === "create_task") {
    actionConfig = { type: "create_task", title: actionTitle.data, description: actionDescription.data, priority: priority.data, timezone: "UTC" };
  } else if (actionType.data === "in_app_notice") {
    if (actionDescription.data.length < 2) return { error: "Une notification doit contenir un message d’au moins 2 caractères." };
    actionConfig = { type: "in_app_notice", title: actionTitle.data, body: actionDescription.data, ...(recipient.data ? { user_id: recipient.data } : {}) };
  } else {
    actionConfig = { type: "request_approval", title: actionTitle.data, description: actionDescription.data, expires_in_days: 7, ...(recipient.data ? { approver_user_id: recipient.data } : {}) };
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return { error: "Votre session n’est plus disponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour créer une règle." };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId.data).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "La création de règles est réservée aux responsables actifs." };
  }

  const { error } = await supabase.rpc("save_automation_rule_version", {
    target_organization_id: organizationId.data,
    target_rule_id: null,
    target_name: name.data,
    target_description: description.data || null,
    target_trigger_config: { event_type: eventType.data },
    target_condition_tree: conditionTree,
    target_actions: [actionConfig],
    publish_version: publish,
  });
  if (error) return { error: "La règle n’a pas été enregistrée. Vérifiez les paramètres et les droits, puis réessayez." };
  revalidatePath("/app/" + organizationId.data + "/automations");
  return { success: publish ? "Règle enregistrée et activée." : "Brouillon enregistré. Vous pourrez l’activer après vérification." };
}
