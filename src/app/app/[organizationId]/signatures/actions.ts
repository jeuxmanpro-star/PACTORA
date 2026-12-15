"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { encryptSignatureEmailPayload } from "@/lib/signature-email";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CreatedInvitation {
  signerName: string;
  signerEmail: string;
  signingOrder: number;
  invitationUrl: string;
}
export interface CreateSignatureRequestState {
  error?: string;
  success?: string;
  requestId?: string;
  emailQueuedCount?: number;
  invitations?: CreatedInvitation[];
}

const signerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
});
const inputSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  signers: z.array(signerSchema).min(1).max(10),
  expirationDays: z.coerce.number().int().min(1).max(7),
}).superRefine((value, context) => {
  const emails = new Set<string>();
  value.signers.forEach((signer, index) => {
    const email = signer.email.trim().toLowerCase();
    if (emails.has(email)) context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["signers", index, "email"],
      message: "Chaque signataire doit avoir une adresse e-mail distincte.",
    });
    emails.add(email);
  });
});

export async function createExternalSignatureRequestAction(
  _previous: CreateSignatureRequestState,
  formData: FormData,
): Promise<CreateSignatureRequestState> {
  let signersInput: unknown;
  try { signersInput = JSON.parse(String(formData.get("signers") ?? "[]")); }
  catch { return { error: "La liste des signataires est invalide." }; }

  const parsed = inputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    documentVersionId: formData.get("documentVersionId"),
    signers: signersInput,
    expirationDays: formData.get("expirationDays"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Vérifiez le document, les signataires et la durée de validité." };
  }

  const input = parsed.data;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service d'authentification est momentanément indisponible." }; }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const [{ data: membership }, { data: organization }] = await Promise.all([
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", input.organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organizations").select("name").eq("id", input.organizationId).maybeSingle(),
  ]);
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les responsables actifs de l'organisation peuvent créer une demande de signature." };
  }

  const { data: document } = await supabase.from("documents")
    .select("id,title,status,archived_at").eq("id", input.documentId)
    .eq("organization_id", input.organizationId).maybeSingle();
  if (!document || document.status !== "active" || document.archived_at) {
    return { error: "Le document est introuvable, archivé ou inactif." };
  }
  const { data: version } = await supabase.from("document_versions")
    .select("id,document_id,organization_id,checksum_sha256").eq("id", input.documentVersionId)
    .eq("document_id", input.documentId).eq("organization_id", input.organizationId).maybeSingle();
  if (!version || !/^[a-f0-9]{64}$/.test(version.checksum_sha256 ?? "")) {
    return { error: "Cette version ne possède pas d'empreinte SHA-256 exploitable. Elle ne peut pas être envoyée à la signature." };
  }

  const origin = process.env.NEXT_PUBLIC_APP_URL;
  if (!origin) return { error: "NEXT_PUBLIC_APP_URL doit être configurée avant de créer une invitation." };
  let appOrigin: string;
  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== "https:" && process.env.NODE_ENV === "production") {
      return { error: "L'URL publique Pactora doit utiliser HTTPS en production." };
    }
    appOrigin = parsedOrigin.origin;
  } catch { return { error: "NEXT_PUBLIC_APP_URL n'est pas une URL valide." }; }

  const invitations = input.signers.map((signer, index) => {
    const rawToken = randomBytes(32).toString("base64url");
    return {
      signerName: signer.name,
      signerEmail: signer.email.trim().toLowerCase(),
      signingOrder: index + 1,
      rawToken,
      tokenHash: createHash("sha256").update(rawToken).digest("hex"),
    };
  });
  const expiresAt = new Date(Date.now() + input.expirationDays * 24 * 60 * 60 * 1000).toISOString();
  const { data: requestId, error } = await supabase.rpc("create_signature_request", {
    target_organization_id: input.organizationId,
    target_document_id: input.documentId,
    target_document_version_id: input.documentVersionId,
    target_signers: invitations.map((invitation) => ({
      signer_type: "external",
      display_name: invitation.signerName,
      email: invitation.signerEmail,
      signing_order: invitation.signingOrder,
      invitation_token_hash: invitation.tokenHash,
    })),
    target_expires_at: expiresAt,
  });
  if (error || !requestId) {
    return { error: "La demande n'a pas pu être créée. Vérifiez les droits, la version du document et les migrations Pactora Sign." };
  }

  let emailQueuedCount = 0;
  const emailDeliveryConfigured = Boolean(
    process.env.PACTORA_EMAIL_ENCRYPTION_KEY && process.env.RESEND_API_KEY
    && process.env.PACTORA_EMAIL_FROM && process.env.RESEND_WEBHOOK_SECRET
    && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.CRON_SECRET,
  );
  if (emailDeliveryConfigured) {
    const { data: signerRows } = await supabase.from("signature_signers")
      .select("id,signing_order").eq("signature_request_id", requestId).order("signing_order");
    const signerIdByOrder = new Map((signerRows ?? []).map((row) => [row.signing_order, row.id]));
    for (const invitation of invitations) {
      const signerId = signerIdByOrder.get(invitation.signingOrder);
      if (!signerId) continue;
      try {
        const encryptedPayload = encryptSignatureEmailPayload({
          recipientEmail: invitation.signerEmail,
          signerName: invitation.signerName,
          documentTitle: document.title,
          organizationName: organization?.name ?? "PACTORA",
          invitationUrl: `${appOrigin}/sign/${invitation.rawToken}`,
          expiresAt,
          signingOrder: invitation.signingOrder,
        });
        const { error: queueError } = await supabase.rpc("enqueue_signature_invitation_email", {
          target_signer_id: signerId,
          target_encrypted_payload: encryptedPayload,
        });
        if (!queueError) emailQueuedCount += 1;
      } catch {
        // The signing request remains valid; manual links are returned as a safe fallback.
      }
    }
  }

  revalidatePath(`/app/${input.organizationId}/signatures`);
  const allQueued = emailQueuedCount === invitations.length;
  return {
    success: allQueued
      ? `Demande créée. Les ${emailQueuedCount} invitation(s) sont chiffrées et en attente de configuration des champs PDF ; aucun e-mail ne partira avant cette étape.`
      : emailQueuedCount > 0
        ? `${emailQueuedCount}/${invitations.length} invitation(s) chiffrées et en attente de configuration PDF. Les liens privés sont également affichés pour la remise manuelle des invitations restantes.`
        : `Demande créée pour ${invitations.length} signataire(s). Aucun e-mail n'a été mis en file : utilisez les liens privés ci-dessous.`,
    requestId,
    emailQueuedCount,
    invitations: allQueued ? [] : invitations.map(({ signerName, signerEmail, signingOrder, rawToken }) => ({
      signerName, signerEmail, signingOrder, invitationUrl: `${appOrigin}/sign/${rawToken}`,
    })),
  };
}
