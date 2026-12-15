"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  MAX_DOCUMENT_BYTES,
  buildDocumentStoragePath,
  documentTitleSchema,
  documentTypeSchema,
  documentUploadMetadataSchema,
  hasExpectedDocumentSignature,
} from "@/lib/document";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface UploadDocumentState { error?: string; success?: string; documentId?: string; }

export async function uploadDocumentAction(_previous: UploadDocumentState, formData: FormData): Promise<UploadDocumentState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const title = documentTitleSchema.safeParse(formData.get("title"));
  const documentType = documentTypeSchema.safeParse(formData.get("documentType"));
  const file = formData.get("file");
  if (!organizationId.success || !title.success || !documentType.success || !(file instanceof File)) {
    return { error: "Renseignez le titre, le type et sélectionnez un fichier valide." };
  }
  if (file.size > MAX_DOCUMENT_BYTES) return { error: "Le fichier dépasse la limite de 50 Mio." };

  const metadata = documentUploadMetadataSchema.safeParse({
    originalFilename: file.name,
    mimeType: file.type,
    byteSize: file.size,
  });
  if (!metadata.success) return { error: "Format de fichier non autorisé ou fichier invalide." };

  const signatureBytes = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedDocumentSignature(metadata.data.mimeType, signatureBytes)) {
    return { error: "Le contenu du fichier ne correspond pas à son type déclaré." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: document, error: documentError } = await supabase.from("documents").insert({
    organization_id: organizationId.data,
    title: title.data,
    document_type: documentType.data,
    created_by: auth.user.id,
  }).select("id").single();
  if (documentError || !document) return { error: "Impossible de créer le dossier du document. Vérifiez vos droits." };

  const versionId = crypto.randomUUID();
  const storagePath = buildDocumentStoragePath({
    organizationId: organizationId.data,
    documentId: document.id,
    versionId,
    filename: metadata.data.originalFilename,
  });

  const { error: uploadError } = await supabase.storage
    .from("pactora-private-documents")
    .upload(storagePath, file, { contentType: metadata.data.mimeType, upsert: false });

  if (uploadError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", document.id);
    return { error: "Le fichier n'a pas été téléversé. Le dossier incomplet a été archivé." };
  }

  const { error: versionError } = await supabase.from("document_versions").insert({
    id: versionId,
    document_id: document.id,
    organization_id: organizationId.data,
    version_number: 1,
    storage_path: storagePath,
    original_filename: metadata.data.originalFilename,
    mime_type: metadata.data.mimeType,
    byte_size: metadata.data.byteSize,
    checksum_sha256: createHash("sha256").update(signatureBytes).digest("hex"),
    created_by: auth.user.id,
  });

  if (versionError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", document.id);
    return { error: "Le fichier a été reçu mais son enregistrement sécurisé a échoué. Le dossier a été archivé pour éviter un accès incohérent." };
  }

  revalidatePath(`/app/${organizationId.data}/files`);
  return { success: "Document téléversé dans le coffre privé.", documentId: document.id };
}


import { createHash, randomBytes } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendSignatureInvitationEmail } from "@/lib/email/resend";

const signatureRequestSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  signers: z.array(z.object({
    name: z.string().trim().min(2).max(120),
    email: z.email().max(254),
  })).min(1).max(10),
  expiresInDays: z.coerce.number().int().min(1).max(7),
});

export interface SignatureRequestState {
  error?: string;
  success?: string;
  invitationLinks?: Array<{ name: string; email: string; url: string; emailStatus: "sent" | "failed" | "not_configured" | "tracking_failed" }>;
}

export async function createSignatureRequestAction(
  _previous: SignatureRequestState,
  formData: FormData,
): Promise<SignatureRequestState> {
  let signersInput: unknown;
  try {
    signersInput = JSON.parse(String(formData.get("signers") ?? "[]"));
  } catch {
    return { error: "La liste des signataires est invalide." };
  }

  const parsed = signatureRequestSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    documentVersionId: formData.get("documentVersionId"),
    signers: signersInput,
    expiresInDays: formData.get("expiresInDays"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paramètres de signature invalides." };
  const normalizedEmails = parsed.data.signers.map((signer) => signer.email.trim().toLowerCase());
  if (new Set(normalizedEmails).size !== normalizedEmails.length) return { error: "Chaque signataire doit avoir une adresse e-mail différente." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les gestionnaires de l'organisation peuvent créer une demande de signature." };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: sourceDocument }, { data: sourceVersion, error: versionLookupError }] = await Promise.all([
    admin.from("documents").select("id,status,title").eq("id", parsed.data.documentId).eq("organization_id", parsed.data.organizationId).maybeSingle(),
    admin.from("document_versions").select("id,storage_path,checksum_sha256").eq("id", parsed.data.documentVersionId).eq("document_id", parsed.data.documentId).eq("organization_id", parsed.data.organizationId).maybeSingle(),
  ]);
  const { data: organization } = await admin.from("organizations").select("name").eq("id", parsed.data.organizationId).maybeSingle();
  if (versionLookupError || !sourceDocument || sourceDocument.status !== "active" || !sourceVersion) {
    return { error: "Le document ou sa version active est introuvable." };
  }
  if (!sourceVersion.checksum_sha256) {
    const { data: fileBlob, error: downloadError } = await admin.storage
      .from("pactora-private-documents").download(sourceVersion.storage_path);
    if (downloadError || !fileBlob) return { error: "Impossible de vérifier l'intégrité du fichier source." };
    const digest = createHash("sha256").update(new Uint8Array(await fileBlob.arrayBuffer())).digest("hex");
    const { data: updatedVersion, error: checksumError } = await admin.from("document_versions")
      .update({ checksum_sha256: digest })
      .eq("id", sourceVersion.id)
      .eq("organization_id", parsed.data.organizationId)
      .is("checksum_sha256", null)
      .select("id,checksum_sha256")
      .maybeSingle();
    if (checksumError) return { error: "Impossible d'enregistrer l'empreinte d'intégrité du document." };
    if (!updatedVersion) {
      const { data: refreshedVersion } = await admin.from("document_versions")
        .select("checksum_sha256").eq("id", sourceVersion.id).maybeSingle();
      if (refreshedVersion?.checksum_sha256 !== digest) {
        return { error: "L'empreinte du document a changé pendant la vérification. Réessayez." };
      }
    }
  }

  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  if (!configuredOrigin) {
    return { error: "Configurez NEXT_PUBLIC_APP_URL avec l'URL publique officielle avant de créer les invitations." };
  }
  let origin: string;
  try {
    const parsedOrigin = new URL(configuredOrigin);
    const localDevelopmentHost = ["localhost", "127.0.0.1"].includes(parsedOrigin.hostname);
    if (parsedOrigin.protocol !== "https:" && (process.env.NODE_ENV === "production" || !localDevelopmentHost)) {
      return { error: "L'URL publique doit utiliser HTTPS pour distribuer des invitations." };
    }
    origin = parsedOrigin.origin;
  } catch {
    return { error: "NEXT_PUBLIC_APP_URL n'est pas une URL valide." };
  }

  const invitationLinks = parsed.data.signers.map((signer, index) => {
    const token = randomBytes(32).toString("base64url");
    return {
      name: signer.name,
      email: signer.email.trim().toLowerCase(),
      token,
      signing_order: index + 1,
      invitation_token_hash: createHash("sha256").update(token).digest("hex"),
    };
  });

  const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const { data: requestId, error } = await supabase.rpc("create_signature_request", {
    target_organization_id: parsed.data.organizationId,
    target_document_id: parsed.data.documentId,
    target_document_version_id: parsed.data.documentVersionId,
    target_signers: invitationLinks.map((signer) => ({
      signer_type: "external",
      display_name: signer.name,
      email: signer.email,
      signing_order: signer.signing_order,
      invitation_token_hash: signer.invitation_token_hash,
    })),
    target_expires_at: expiresAt,
  });

  if (error || !requestId) {
    return { error: "La demande n'a pas pu être créée. Vérifiez votre rôle, la version du document et les adresses des signataires." };
  }

  const { data: storedSigners, error: signerLookupError } = await supabase.from("signature_signers")
    .select("id,email")
    .eq("signature_request_id", requestId)
    .eq("organization_id", parsed.data.organizationId);
  const signerIdByEmail = new Map((storedSigners ?? []).map((signer) => [signer.email.toLowerCase(), signer.id]));
  const deliveryResults: Array<{ name: string; email: string; url: string; emailStatus: "sent" | "failed" | "not_configured" | "tracking_failed" }> = [];

  for (const signer of invitationLinks) {
    const url = new URL(`/sign/${signer.token}`, origin).toString();
    const signerId = signerIdByEmail.get(signer.email);
    if (signerLookupError || !signerId) {
      deliveryResults.push({ name: signer.name, email: signer.email, url, emailStatus: "tracking_failed" });
      continue;
    }

    const delivery = await sendSignatureInvitationEmail({
      to: signer.email,
      signerName: signer.name,
      organizationName: organization?.name ?? "Votre organisation",
      documentTitle: sourceDocument.title,
      invitationUrl: url,
      requestId: String(requestId),
      signerId,
      expiresAt,
    });

    if (delivery.status === "not_configured") {
      deliveryResults.push({ name: signer.name, email: signer.email, url, emailStatus: "not_configured" });
      continue;
    }

    const { error: trackingError } = await supabase.rpc("record_signature_invitation_delivery", {
      target_request_id: requestId,
      target_signer_id: signerId,
      target_delivery_status: delivery.status,
      target_provider_message_id: delivery.status === "sent" ? delivery.providerMessageId : null,
      target_error_code: delivery.status === "failed" ? delivery.errorCode : null,
    });
    deliveryResults.push({
      name: signer.name,
      email: signer.email,
      url,
      emailStatus: trackingError ? "tracking_failed" : delivery.status,
    });
  }

  const sentCount = deliveryResults.filter((item) => item.emailStatus === "sent").length;
  const notConfiguredCount = deliveryResults.filter((item) => item.emailStatus === "not_configured").length;
  const failedCount = deliveryResults.length - sentCount - notConfiguredCount;
  const success = notConfiguredCount === deliveryResults.length
    ? "Demande créée. L'envoi d'e-mails n'est pas configuré : copiez les liens individuels."
    : failedCount > 0
      ? `Demande créée. ${sentCount} e-mail(s) transmis au fournisseur ; ${failedCount} envoi(s) à vérifier. Les liens restent copiables ci-dessous.`
      : `Demande créée. ${sentCount} invitation(s) transmise(s) au fournisseur d'e-mail.`;

  return { success, invitationLinks: deliveryResults };
}


export interface SignatureLifecycleState {
  error?: string;
  success?: string;
  invitationUrl?: string;
}

async function requireSignatureManager(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les gestionnaires actifs peuvent gérer les demandes de signature." as const };
  }
  return { supabase, user: auth.user };
}

export async function cancelSignatureRequestAction(
  _previous: SignatureLifecycleState,
  formData: FormData,
): Promise<SignatureLifecycleState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    documentId: z.string().uuid(),
    requestId: z.string().uuid(),
    reason: z.string().trim().max(500).optional(),
  }).safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    requestId: formData.get("requestId"),
    reason: formData.get("reason") || undefined,
  });
  if (!parsed.success) return { error: "Paramètres d'annulation invalides." };

  const access = await requireSignatureManager(parsed.data.organizationId);
  if ("error" in access) return { error: access.error };
  const { error } = await access.supabase.rpc("cancel_signature_request", {
    target_request_id: parsed.data.requestId,
    cancellation_reason: parsed.data.reason ?? null,
  });
  if (error) return { error: "La demande n'a pas pu être annulée. Elle est peut-être déjà terminée ou inaccessible." };

  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  return { success: "Demande annulée. Les invitations encore actives ont été révoquées." };
}

export async function renewSignatureInvitationAction(
  _previous: SignatureLifecycleState,
  formData: FormData,
): Promise<SignatureLifecycleState> {
  const parsed = z.object({
    organizationId: z.string().uuid(),
    documentId: z.string().uuid(),
    requestId: z.string().uuid(),
    signerId: z.string().uuid(),
  }).safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    requestId: formData.get("requestId"),
    signerId: formData.get("signerId"),
  });
  if (!parsed.success) return { error: "Paramètres de renouvellement invalides." };

  const access = await requireSignatureManager(parsed.data.organizationId);
  if ("error" in access) return { error: access.error };

  const [{ data: request }, { data: signer }, { data: organization }] = await Promise.all([
    access.supabase.from("signature_requests")
      .select("id,document_id,expires_at,status")
      .eq("id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .maybeSingle(),
    access.supabase.from("signature_signers")
      .select("id,signer_type,display_name,email,status")
      .eq("id", parsed.data.signerId)
      .eq("signature_request_id", parsed.data.requestId)
      .eq("organization_id", parsed.data.organizationId)
      .maybeSingle(),
    access.supabase.from("organizations").select("name")
      .eq("id", parsed.data.organizationId).maybeSingle(),
  ]);
  if (!request || !signer || signer.signer_type !== "external") {
    return { error: "Signataire externe introuvable dans cette organisation." };
  }
  const { data: document } = await access.supabase.from("documents")
    .select("title")
    .eq("id", request.document_id)
    .eq("organization_id", parsed.data.organizationId)
    .maybeSingle();
  if (!document) return { error: "Le document associé à cette demande est introuvable." };

  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  if (!configuredOrigin) return { error: "Configurez NEXT_PUBLIC_APP_URL avant de renouveler une invitation." };
  let origin: string;
  try {
    const parsedOrigin = new URL(configuredOrigin);
    const localDevelopmentHost = ["localhost", "127.0.0.1"].includes(parsedOrigin.hostname);
    if (parsedOrigin.protocol !== "https:" && (process.env.NODE_ENV === "production" || !localDevelopmentHost)) {
      return { error: "L'URL publique doit utiliser HTTPS pour distribuer des invitations." };
    }
    origin = parsedOrigin.origin;
  } catch {
    return { error: "NEXT_PUBLIC_APP_URL n'est pas une URL valide." };
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const requestedExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await access.supabase.rpc("renew_signature_invitation", {
    target_request_id: parsed.data.requestId,
    target_signer_id: parsed.data.signerId,
    replacement_token_hash: tokenHash,
    requested_expires_at: requestedExpiry,
  });
  if (error) return { error: "L'invitation n'a pas pu être renouvelée. Vérifiez que la demande est encore active et que le signataire n'a pas déjà signé." };

  const invitationUrl = new URL(`/sign/${token}`, origin).toString();
  const delivery = await sendSignatureInvitationEmail({
    to: signer.email,
    signerName: signer.display_name,
    organizationName: organization?.name ?? "Votre organisation",
    documentTitle: document.title,
    invitationUrl,
    requestId: parsed.data.requestId,
    signerId: signer.id,
    expiresAt: request.expires_at,
    deliveryAttemptId: tokenHash.slice(0, 16),
  });
  let deliveryMessage = "L'ancien lien est invalidé. Copiez le nouveau lien pour le transmettre.";
  if (delivery.status !== "not_configured") {
    const { error: trackingError } = await access.supabase.rpc("record_signature_invitation_delivery", {
      target_request_id: parsed.data.requestId,
      target_signer_id: signer.id,
      target_delivery_status: delivery.status,
      target_provider_message_id: delivery.status === "sent" ? delivery.providerMessageId : null,
      target_error_code: delivery.status === "failed" ? delivery.errorCode : null,
    });
    deliveryMessage = trackingError
      ? "L'ancien lien est invalidé. L'envoi a été tenté, mais son suivi doit être vérifié."
      : delivery.status === "sent"
        ? "Le nouveau lien a été transmis au fournisseur d'e-mail. La remise en boîte de réception n'est pas garantie."
        : "L'ancien lien est invalidé. L'envoi e-mail a échoué ; copiez le nouveau lien pour le transmettre manuellement.";
  }

  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  return {
    success: `Invitation renouvelée pour ${signer.display_name}. ${deliveryMessage}`,
    invitationUrl,
  };
}
