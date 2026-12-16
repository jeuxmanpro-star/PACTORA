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
