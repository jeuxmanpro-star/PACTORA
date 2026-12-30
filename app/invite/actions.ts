"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { invitationTokenSchema } from "@/lib/team";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface InvitationAcceptState { error?: string; }

export async function acceptInvitationAction(
  _previous: InvitationAcceptState,
  formData: FormData,
): Promise<InvitationAcceptState> {
  const token = invitationTokenSchema.safeParse(formData.get("token"));
  if (!token.success) return { error: "Ce lien d’invitation est invalide." };
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service d’authentification n’est pas disponible." };
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous avec l’adresse e-mail qui a reçu l’invitation, puis rouvrez ce lien." };

  const tokenHash = createHash("sha256").update(token.data).digest("hex");
  const { data: organizationId, error } = await supabase.rpc("accept_org_invitation", {
    provided_token_hash: tokenHash,
  });
  if (error || typeof organizationId !== "string") {
    if (error?.code === "42501") return { error: "Cette invitation est réservée à une autre adresse e-mail ou à un accès non autorisé." };
    if (error?.code === "P0002") return { error: "Cette invitation n’existe pas ou a été révoquée." };
    return { error: "L’invitation est expirée, déjà utilisée ou indisponible." };
  }
  revalidatePath("/app");
  redirect(`/app/${organizationId}`);
}
