"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hashPublicVerificationToken } from "@/lib/signature-public-verification";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface PublicVerificationState {
  error?: string;
  success?: string;
  verificationPath?: string;
}

const contextSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  requestId: z.string().uuid(),
});

async function getManagerContext(organizationId: string) {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Service d’authentification indisponible." as const };
  }
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth.user) return { error: "Session expirée. Reconnectez-vous." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les gestionnaires actifs peuvent gérer les liens publics." as const };
  }
  return { supabase, userId: auth.user.id };
}

function readContext(formData: FormData) {
  return contextSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    requestId: formData.get("requestId"),
  });
}

function refreshContext(context: z.infer<typeof contextSchema>) {
  revalidatePath(`/app/${context.organizationId}/files/${context.documentId}/signatures/${context.requestId}`);
}

export async function createPublicVerificationAction(
  _previous: PublicVerificationState,
  formData: FormData,
): Promise<PublicVerificationState> {
  const parsed = readContext(formData);
  if (!parsed.success) return { error: "Dossier de signature invalide." };
  const context = parsed.data;
  const access = await getManagerContext(context.organizationId);
  if ("error" in access) return { error: access.error };

  const finalizationId = z.string().uuid().safeParse(formData.get("finalizationId"));
  if (!finalizationId.success) return { error: "Finalisation PDF invalide." };
  const { data: finalization } = await access.supabase.from("signature_pdf_finalizations")
    .select("id")
    .eq("id", finalizationId.data)
    .eq("organization_id", context.organizationId)
    .eq("document_id", context.documentId)
    .eq("signature_request_id", context.requestId)
    .eq("status", "ready")
    .maybeSingle();
  if (!finalization) return { error: "Aucun PDF final vérifié n’est disponible." };

  const token = randomBytes(32).toString("base64url");
  const publicReference = `PCT-SIG-${randomBytes(4).toString("hex").toUpperCase()}`;
  const { error } = await access.supabase.rpc("create_signature_public_verification", {
    target_finalization_id: finalization.id,
    target_token_sha256: hashPublicVerificationToken(token),
    target_public_reference: publicReference,
  });
  if (error) return { error: "Le lien public n’a pas pu être créé. Vérifiez les migrations et réessayez." };

  refreshContext(context);
  return {
    success: "Lien créé. Tout ancien lien de vérification de ce PDF a été révoqué.",
    verificationPath: `/verify/${token}`,
  };
}

export async function revokePublicVerificationAction(
  _previous: PublicVerificationState,
  formData: FormData,
): Promise<PublicVerificationState> {
  const parsed = readContext(formData);
  if (!parsed.success) return { error: "Dossier de signature invalide." };
  const context = parsed.data;
  const access = await getManagerContext(context.organizationId);
  if ("error" in access) return { error: access.error };

  const verificationId = z.string().uuid().safeParse(formData.get("verificationId"));
  const finalizationId = z.string().uuid().safeParse(formData.get("finalizationId"));
  if (!verificationId.success || !finalizationId.success) return { error: "Lien de vérification invalide." };

  const { data: finalization } = await access.supabase.from("signature_pdf_finalizations")
    .select("id")
    .eq("id", finalizationId.data)
    .eq("organization_id", context.organizationId)
    .eq("document_id", context.documentId)
    .eq("signature_request_id", context.requestId)
    .eq("status", "ready")
    .maybeSingle();
  if (!finalization) return { error: "PDF final indisponible." };

  const { error } = await access.supabase.rpc("revoke_signature_public_verification", {
    target_verification_id: verificationId.data,
  });
  if (error) return { error: "Le lien n’a pas pu être révoqué." };
  refreshContext(context);
  return { success: "Lien public révoqué. Il ne permet plus de vérifier ce document." };
}
