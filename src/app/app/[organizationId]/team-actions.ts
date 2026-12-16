"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { normalizeInvitationEmail, teamInvitationRevokeSchema, teamInvitationSchema, teamMemberUpdateSchema } from "@/lib/team";

export interface TeamActionState {
  error?: string;
  success?: string;
  invitationUrl?: string;
}

function invitationBaseUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" && url.hostname !== "localhost") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export async function createOrganizationInvitationAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const parsed = teamInvitationSchema.safeParse({
    organizationId: formData.get("organizationId"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { error: "Vérifiez l’organisation, l’adresse e-mail et le rôle choisi." };
  const baseUrl = invitationBaseUrl();
  if (!baseUrl) return { error: "Configurez NEXT_PUBLIC_APP_URL en HTTPS avant de générer des invitations." };

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service de données n’est pas disponible." };
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour gérer les invitations." };

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { error } = await supabase.rpc("create_org_invitation", {
    target_organization_id: parsed.data.organizationId,
    target_email: normalizeInvitationEmail(parsed.data.email),
    target_role: parsed.data.role,
    target_token_hash: tokenHash,
  });
  if (error) {
    if (error.code === "42501") return { error: "Seuls les propriétaires et administrateurs peuvent inviter des membres." };
    if (error.code === "23505") return { error: "Cette personne est déjà membre de l’organisation." };
    if (error.code === "23514") return { error: "Cette personne possède un accès suspendu. Réactivez son compte depuis l’équipe." };
    return { error: "Impossible de créer l’invitation. Vérifiez la migration de collaboration." };
  }

  const invitationUrl = new URL("/invite/accept", baseUrl);
  invitationUrl.searchParams.set("token", token);
  revalidatePath(`/app/${parsed.data.organizationId}/team`);
  return {
    success: "Invitation créée. Transmettez ce lien à la personne concernée ; il expire dans 7 jours.",
    invitationUrl: invitationUrl.toString(),
  };
}

export async function updateOrganizationMemberAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const parsed = teamMemberUpdateSchema.safeParse({
    organizationId: formData.get("organizationId"),
    userId: formData.get("userId"),
    role: formData.get("role"),
    status: formData.get("status"),
  });
  if (!parsed.success) return { error: "Les paramètres de membre sont invalides." };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour modifier les accès." };
  const { error } = await supabase.rpc("update_org_member", {
    target_organization_id: parsed.data.organizationId,
    target_user_id: parsed.data.userId,
    next_role: parsed.data.role,
    next_status: parsed.data.status,
  });
  if (error) {
    if (error.code === "42501") return { error: "Action refusée : vous ne pouvez pas modifier votre propre accès ni les rôles propriétaire/administrateur." };
    if (error.code === "P0002") return { error: "Ce membre n’existe plus dans cet espace." };
    return { error: "La modification des accès a échoué." };
  }
  revalidatePath(`/app/${parsed.data.organizationId}/team`);
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Les accès du membre ont été mis à jour." };
}

export async function revokeOrganizationInvitationAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const parsed = teamInvitationRevokeSchema.safeParse({
    organizationId: formData.get("organizationId"),
    invitationId: formData.get("invitationId"),
  });
  if (!parsed.success) return { error: "Invitation invalide." };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour révoquer cette invitation." };
  const { error } = await supabase.rpc("revoke_org_invitation", { target_organization_id: parsed.data.organizationId, target_invitation_id: parsed.data.invitationId });
  if (error) return { error: "Impossible de révoquer cette invitation. Elle a peut-être déjà été utilisée." };
  revalidatePath(`/app/${parsed.data.organizationId}/team`);
  return { success: "Invitation révoquée." };
}

