"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseTaskLinkedRecord } from "@/lib/organization-task";

type ActionState = { success?: string; error?: string };
const uuid = z.string().uuid();
const statuses = ["open","in_progress","blocked","completed","cancelled"] as const;
function textValue(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}
async function getAuthorizedContext(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Votre session a expiré." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id",organizationId)
    .eq("user_id",auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { error: "Accès à cet espace refusé." as const };
  return { supabase, userId: auth.user.id, role: membership.role };
}
function refresh(organizationId: string) {
  revalidatePath("/app/" + organizationId + "/tasks");
  revalidatePath("/app/" + organizationId);
  revalidatePath("/app/" + organizationId + "/notifications");
}

export async function createOrganizationTaskAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const organizationId = uuid.safeParse(textValue(formData,"organizationId"));
  const assigneeId = uuid.safeParse(textValue(formData,"assigneeId"));
  const title = z.string().trim().min(2).max(160).safeParse(textValue(formData,"title"));
  const description = z.string().max(4000).safeParse(textValue(formData,"description"));
  const priority = z.enum(["low","normal","high","urgent"]).safeParse(textValue(formData,"priority") || "normal");
  const timezone = z.string().min(1).max(80).safeParse(textValue(formData,"timezone"));
  const linkedRecord = parseTaskLinkedRecord(textValue(formData,"linkedRecord"));
  if (textValue(formData,"linkedRecord") && !linkedRecord) {
    return { error: "Le dossier associé sélectionné est invalide." };
  }
  const linkedType = linkedRecord?.type ?? null;
  const linkedId = linkedRecord?.id ?? null;
  const dueLocalRaw = textValue(formData,"dueLocal");
  const dueLocal = dueLocalRaw ? z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).safeParse(dueLocalRaw) : {success:true as const,data:""};
  if (!organizationId.success || !assigneeId.success || !title.success || !description.success || !priority.success || !timezone.success || !dueLocal.success) {
    return { error: "Vérifiez les informations de la tâche." };
  }
  const context = await getAuthorizedContext(organizationId.data);
  if ("error" in context) return { error: context.error };
  if (!["owner","admin","manager"].includes(context.role)) return { error: "Seuls les responsables peuvent créer et attribuer une tâche." };
  const { error } = await context.supabase.rpc("create_organization_task",{
    target_organization_id: organizationId.data,
    task_title: title.data,
    task_description: description.data || null,
    target_assignee_id: assigneeId.data,
    due_local: dueLocal.data ? dueLocal.data.replace("T"," ") : null,
    due_timezone: timezone.data,
    task_priority: priority.data,
    linked_type: linkedType,
    linked_id: linkedId,
  });
  if (error) return { error: error.message.includes("active organization member") ? "Le membre choisi n’est plus actif." : "La tâche n’a pas pu être créée. Vérifiez les informations et les droits." };
  refresh(organizationId.data);
  return { success: "Tâche créée et attribuée." };
}

export async function updateOrganizationTaskStatusAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const organizationId = uuid.safeParse(textValue(formData,"organizationId"));
  const taskId = uuid.safeParse(textValue(formData,"taskId"));
  const status = z.enum(statuses).safeParse(textValue(formData,"status"));
  if (!organizationId.success || !taskId.success || !status.success) return { error: "Action invalide." };
  const context = await getAuthorizedContext(organizationId.data);
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("set_organization_task_status",{
    target_task_id: taskId.data,next_status: status.data,
  });
  if (error) return { error: error.message.includes("reopen") ? "Seul un responsable peut rouvrir une tâche terminée." : "Le changement d’état a été refusé." };
  refresh(organizationId.data);
  return { success: "État de la tâche mis à jour." };
}

export async function reassignOrganizationTaskAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const organizationId = uuid.safeParse(textValue(formData,"organizationId"));
  const taskId = uuid.safeParse(textValue(formData,"taskId"));
  const assigneeId = uuid.safeParse(textValue(formData,"assigneeId"));
  if (!organizationId.success || !taskId.success || !assigneeId.success) return { error: "Réattribution invalide." };
  const context = await getAuthorizedContext(organizationId.data);
  if ("error" in context) return { error: context.error };
  if (!["owner","admin","manager"].includes(context.role)) return { error: "Permission responsable requise." };
  const { error } = await context.supabase.rpc("reassign_organization_task",{
    target_task_id: taskId.data,next_assignee_id: assigneeId.data,
  });
  if (error) return { error: "La tâche n’a pas pu être réattribuée." };
  refresh(organizationId.data);
  return { success: "Tâche réattribuée." };
}


export async function addOrganizationTaskCommentAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const organizationId = uuid.safeParse(textValue(formData,"organizationId"));
  const taskId = uuid.safeParse(textValue(formData,"taskId"));
  const body = z.string().trim().min(1).max(2000).safeParse(textValue(formData,"body"));
  if (!organizationId.success || !taskId.success || !body.success) {
    return { error: "Le commentaire doit contenir entre 1 et 2 000 caractères." };
  }
  const context = await getAuthorizedContext(organizationId.data);
  if ("error" in context) return { error: context.error };
  const { error } = await context.supabase.rpc("add_organization_task_comment", {
    target_task_id: taskId.data,
    comment_body: body.data,
  });
  if (error) {
    if (error.message.includes("discussion access denied")) return { error: "Vous ne participez pas à cette tâche." };
    if (error.message.includes("Cancelled tasks")) return { error: "Une tâche annulée ne peut plus recevoir de commentaire." };
    return { error: "Le commentaire n’a pas pu être publié. Vérifiez vos droits et réessayez." };
  }
  refresh(organizationId.data);
  return { success: "Commentaire publié." };
}
