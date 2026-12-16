"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildAutomationAction, buildAutomationCondition } from "@/lib/automation-studio";

const uuid = z.string().uuid();
type ActionState = { success?: string; error?: string };
function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function managerContext(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Votre session a expiré." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "La gestion des automatisations est réservée aux responsables." as const };
  }
  return { supabase, userId: auth.user.id };
}

function refresh(organizationId: string) {
  revalidatePath("/app/" + organizationId + "/automations");
  revalidatePath("/app/" + organizationId);
  revalidatePath("/app/" + organizationId + "/tasks");
  revalidatePath("/app/" + organizationId + "/notifications");
}

export async function createAutomationRuleAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const organizationId = uuid.safeParse(field(formData, "organizationId"));
  const name = z.string().min(2).max(120).safeParse(field(formData, "name"));
  const description = z.string().max(2000).safeParse(field(formData, "description"));
  const eventType = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/).safeParse(field(formData, "eventType"));
  const conditionMode = z.enum(["none", "match"]).safeParse(field(formData, "conditionMode") || "none");
  const conditionField = z.enum(["payload.currency", "payload.document_type", "payload.document_number"]).safeParse(field(formData, "conditionField") || "payload.currency");
  const conditionOperator = z.enum(["eq", "neq", "contains"]).safeParse(field(formData, "conditionOperator") || "eq");
  const actionType = z.enum(["create_task", "in_app_notice"]).safeParse(field(formData, "actionType"));
  const title = z.string().min(2).max(140).safeParse(field(formData, "actionTitle"));
  const details = z.string().max(4000).safeParse(field(formData, "actionDetails"));
  const assigneeRaw = field(formData, "assigneeId");
  const assigneeId = assigneeRaw ? uuid.safeParse(assigneeRaw) : { success: true as const, data: "" };
  const priority = z.enum(["low", "normal", "high", "urgent"]).safeParse(field(formData, "priority") || "normal");
  if (!organizationId.success || !name.success || !description.success || !eventType.success ||
      !conditionMode.success || !conditionField.success || !conditionOperator.success ||
      !actionType.success || !title.success || !details.success || !assigneeId.success || !priority.success) {
    return { error: "Certains champs sont invalides. Vérifiez le formulaire." };
  }

  const context = await managerContext(organizationId.data);
  if ("error" in context) return { error: context.error };

  try {
    const conditionTree = buildAutomationCondition({
      mode: conditionMode.data,
      field: conditionField.data,
      operator: conditionOperator.data,
      value: field(formData, "conditionValue"),
    });
    const action = buildAutomationAction({
      type: actionType.data,
      title: title.data,
      details: details.data,
      assigneeId: assigneeId.data || undefined,
      priority: priority.data,
    });
    const { error } = await context.supabase.rpc("save_automation_rule_version", {
      target_organization_id: organizationId.data,
      target_rule_id: null,
      target_name: name.data,
      target_description: description.data || null,
      target_trigger_config: { event_type: eventType.data },
      target_condition_tree: conditionTree,
      target_actions: [action],
      publish_version: true,
    });
    if (error) return { error: error.message.includes("allow-listed") ? "Cet événement n’est pas disponible." : "La règle n’a pas pu être créée. Vérifiez les droits et la configuration." };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Configuration invalide." };
  }

  refresh(organizationId.data);
  return { success: "Règle créée, version publiée et automatisation activée." };
}

export async function setAutomationRuleEnabledAction(formData: FormData): Promise<void> {
  const organizationId = uuid.safeParse(field(formData, "organizationId"));
  const ruleId = uuid.safeParse(field(formData, "ruleId"));
  const shouldEnable = z.enum(["true", "false"]).safeParse(field(formData, "shouldEnable"));
  if (!organizationId.success || !ruleId.success || !shouldEnable.success) return;
  const context = await managerContext(organizationId.data);
  if ("error" in context) return;
  const { error } = await context.supabase.rpc("set_automation_rule_enabled", {
    target_organization_id: organizationId.data,
    target_rule_id: ruleId.data,
    should_enable: shouldEnable.data === "true",
  });
  if (!error) refresh(organizationId.data);
}
