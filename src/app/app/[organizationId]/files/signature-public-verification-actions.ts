"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createPublicVerificationToken,
  hashPublicVerificationToken,
} from "@/lib/signature-public-verification";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface PublicVerificationState {
  error?: string;
  success?: string;
  verificationPath?: string;
  verificationId?: string;
}

const contextSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  requestId: z.string().uuid(),
});

async function authorizeManager(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." as const };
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

function revalidateContext(context: z.infer<typeof contextSchema>) {
  revalidatePath(`/app/${context.organizationId}/files/${context.documentId}/signatures/${context.requestId}`);
}

export async function createPublicVerificationAction(
  _previous: PublicVerificationState,
  formData: FormData,
): Promise<PublicVerificationState> {
  const parsed = readContext(formData);
  if (!parsed.success) return { error: "Dossier de signature invalide." };
  const context = parsed.data;
  const access = await authorizeManager(context.organizationId);
  if ("error" in access) return { error: access.error };

  const { data: finalization } = await access.supabase.from("signature_pdf_finalizations")
    .select("id")
    .eq("id", String(formData.get("finalizationId") ?? ""))
    .eq("organization_id", context.organizationId)
    .eq("document_id", context.documentId)
    .eq("signature_request_id", context.requestId)
    .eq("status", "ready")
    .maybeSingle();
  if (!finalization) return { error: "Aucun PDF final vérifié n'est disponible pour ce dossier." };

  const token = createPublicVerificationToken();
  const { data: verificationId, error } = await access.supabase.rpc("create_signature_public_verification", {
    target_finalization_id: finalization.id,
    target_token_sha256: hashPublicVerificationToken(token),
  });
  if (error || typeof verificationId !== "string") {
    return { error: "Le lien public n'a pas pu être créé. Vérifiez les migrations et réessayez." };
  }

  revalidateContext(context);
  return {
    success: "Lien de vérification créé. Tout ancien lien de ce PDF a été révoqué.",
    verificationPath: `/verify/${token}`,
    verificationId,
  };
}

export async function revokePublicVerificationAction(
  _previous: PublicVerificationState,
  formData: FormData,
): Promise<PublicVerificationState> {
  const parsed = readContext(formData);
  if (!parsed.success) return { error: "Dossier de signature invalide." };
  const context = parsed.data;
  const access = await authorizeManager(context.organizationId);
  if ("error" in access) return { error: access.error };

  const verificationId = z.string().uuid().safeParse(formData.get("verificationId"));
  if (!verificationId.success) return { error: "Lien de vérification invalide." };

  const { data: finalization } = await access.supabase.from("signature_pdf_finalizations")
    .select("id")
    .eq("id", String(formData.get("finalizationId") ?? ""))
    .eq("organization_id", context.organizationId)
    .eq("document_id", context.documentId)
    .eq("signature_request_id", context.requestId)
    .eq("status", "ready")
    .maybeSingle();
  if (!finalization) return { error: "PDF final indisponible." };

  const { data: verification } = await access.supabase.from("signature_public_verifications")
    .select("id")
    .eq("id", verificationId.data)
    .eq("finalization_id", finalization.id)
    .eq("status", "active")
    .maybeSingle();
  if (!verification) return { error: "Ce lien n'est plus actif." };

  const { error } = await access.supabase.rpc("revoke_signature_public_verification", {
    target_verification_id: verification.id,
  });
  if (error) return { error: "Le lien n'a pas pu être révoqué." };

  revalidateContext(context);
  return { success: "Lien public révoqué. Les visiteurs ne peuvent plus vérifier ce document avec cet ancien lien." };
}
