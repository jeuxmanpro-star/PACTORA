"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CancelSignatureRequestState {
  error?: string;
  success?: string;
}

const schema = z.object({
  organizationId: z.string().uuid(),
  requestId: z.string().uuid(),
});

export async function cancelSignatureRequestAction(_previous: CancelSignatureRequestState, formData: FormData): Promise<CancelSignatureRequestState> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    requestId: formData.get("requestId"),
  });
  if (!parsed.success) return { error: "La demande sélectionnée est invalide." };

  const { organizationId, requestId } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les responsables actifs peuvent annuler une demande." };
  }

  const { error } = await supabase.rpc("cancel_signature_request", {
    target_signature_request_id: requestId,
  });
  if (error) {
    return { error: "Annulation impossible : la demande est peut-être déjà terminée, expirée ou annulée." };
  }

  revalidatePath(`/app/${organizationId}/signatures`);
  return { success: "Demande annulée. Les invitations en attente ne sont désormais plus utilisables." };
}
