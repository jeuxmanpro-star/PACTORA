"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CreateSignatureRequestState {
  error?: string;
  success?: string;
  invitationUrl?: string;
  requestId?: string;
}

const inputSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  signerName: z.string().trim().min(2).max(120),
  signerEmail: z.string().trim().email().max(254),
  expirationDays: z.coerce.number().int().min(1).max(30),
});

export async function createExternalSignatureRequestAction(
  _previous: CreateSignatureRequestState,
  formData: FormData,
): Promise<CreateSignatureRequestState> {
  const parsed = inputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    documentVersionId: formData.get("documentVersionId"),
    signerName: formData.get("signerName"),
    signerEmail: formData.get("signerEmail"),
    expirationDays: formData.get("expirationDays"),
  });
  if (!parsed.success) return { error: "Vérifiez le document, le signataire et la durée de validité." };

  const input = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", input.organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les responsables actifs de l'organisation peuvent créer une demande de signature." };
  }

  const { data: document } = await supabase
    .from("documents")
    .select("id,title,status,archived_at")
    .eq("id", input.documentId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  if (!document || document.status !== "active" || document.archived_at) {
    return { error: "Le document est introuvable, archivé ou inactif." };
  }

  const { data: version } = await supabase
    .from("document_versions")
    .select("id,document_id,organization_id,version_number,checksum_sha256")
    .eq("id", input.documentVersionId)
    .eq("document_id", input.documentId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  if (!version || !/^[a-f0-9]{64}$/.test(version.checksum_sha256 ?? "")) {
    return { error: "Cette version ne possède pas d'empreinte SHA-256 exploitable. Elle ne peut pas être envoyée à la signature." };
  }

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + input.expirationDays * 24 * 60 * 60 * 1000).toISOString();
  const { data: requestId, error } = await supabase.rpc("create_signature_request", {
    target_organization_id: input.organizationId,
    target_document_id: input.documentId,
    target_document_version_id: input.documentVersionId,
    target_signers: [{
      signer_type: "external",
      display_name: input.signerName,
      email: input.signerEmail.toLowerCase(),
      signing_order: 1,
      invitation_token_hash: tokenHash,
    }],
    target_expires_at: expiresAt,
  });

  if (error || !requestId) {
    return { error: "La demande n'a pas pu être créée. Vérifiez les droits, la version du document et les migrations Pactora Sign." };
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL;
  if (!origin) {
    return { error: "La demande a été créée, mais l'URL publique n'est pas configurée. Configurez NEXT_PUBLIC_APP_URL avant de distribuer les invitations." };
  }
  revalidatePath(`/app/${input.organizationId}/signatures`);
  return {
    success: "Demande créée. Le lien d'invitation est affiché une seule fois : copiez-le et transmettez-le au signataire.",
    requestId,
    invitationUrl: `${origin.replace(/\/$/, "")}/sign/${rawToken}`,
  };
}
