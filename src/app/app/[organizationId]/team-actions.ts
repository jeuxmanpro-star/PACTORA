"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface TeamActionState {
  error?: string;
  success?: string;
  invitationUrl?: string;
}

const organizationIdSchema = z.string().uuid();
const emailSchema = z.string().trim().email().max(254);
const roleSchema = z.enum(["manager", "member", "viewer"]);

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
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  const email = emailSchema.safeParse(formData.get("email"));
  const role = roleSchema.safeParse(formData.get("role"));
  if (!organizationId.success || !email.success || !role.success) {
    return { error: "Vérifiez l’organisation, l’adresse e-mail et le rôle choisi." };
  }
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
  const { data, error } = await supabase.rpc("create_org_invitation", {
    target_organization_id: organizationId.data,
    target_email: email.data.toLowerCase(),
    target_role: role.data,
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
  revalidatePath(`/app/${organizationId.data}/team`);
  return {
    success: "Invitation créée. Transmettez ce lien à la personne concernée ; il expire dans 7 jours.",
    invitationUrl: invitationUrl.toString(),
  };
}

export async function updateOrganizationMemberAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  const userId = z.string().uuid().safeParse(formData.get("userId"));
  const role = roleSchema.safeParse(formData.get("role"));
  const status = z.enum(["active", "suspended"]).safeParse(formData.get("status"));
  if (!organizationId.success || !userId.success || !role.success || !status.success) {
    return { error: "Les paramètres de membre sont invalides." };
  }
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour modifier les accès." };
  const { error } = await supabase.rpc("update_org_member", {
    target_organization_id: organizationId.data,
    target_user_id: userId.data,
    next_role: role.data,
    next_status: status.data,
  });
  if (error) {
    if (error.code === "42501") return { error: "Action refusée : vous ne pouvez pas modifier votre propre accès ni les rôles propriétaire/administrateur." };
    if (error.code === "P0002") return { error: "Ce membre n’existe plus dans cet espace." };
    return { error: "La modification des accès a échoué." };
  }
  revalidatePath(`/app/${organizationId.data}/team`);
  revalidatePath(`/app/${organizationId.data}`);
  return { success: "Les accès du membre ont été mis à jour." };
}

export async function revokeOrganizationInvitationAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  const invitationId = z.string().uuid().safeParse(formData.get("invitationId"));
  if (!organizationId.success || !invitationId.success) return { error: "Invitation invalide." };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour révoquer cette invitation." };
  const { error } = await supabase.rpc("revoke_org_invitation", { target_invitation_id: invitationId.data });
  if (error) return { error: "Impossible de révoquer cette invitation. Elle a peut-être déjà été utilisée." };
  revalidatePath(`/app/${organizationId.data}/team`);
  return { success: "Invitation révoquée." };
}

export async function acceptOrganizationInvitationAction(
  _previous: TeamActionState,
  formData: FormData,
): Promise<TeamActionState> {
  const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(formData.get("token"));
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
