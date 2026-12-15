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
import { createSigningToken, hashSigningToken, sha256Hex } from "@/lib/signature";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
    checksum_sha256: sha256Hex(signatureBytes),
    created_by: auth.user.id,
  });

  if (versionError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", document.id);
    return { error: "Le fichier a été reçu mais son enregistrement sécurisé a échoué. Le dossier a été archivé pour éviter un accès incohérent." };
  }

  revalidatePath(`/app/${organizationId.data}/files`);
  return { success: "Document téléversé dans le coffre privé.", documentId: document.id };
}


export interface CreateSignatureRequestState {
  error?: string;
  success?: string;
  signingUrl?: string;
}

const createSignatureRequestInputSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  signerKind: z.enum(["external", "internal"]),
  signerName: z.string().trim().min(2).max(160).optional(),
  signerEmail: z.string().trim().email().max(254).optional(),
  internalUserId: z.string().uuid().optional(),
  expiryDays: z.coerce.number().int().min(1).max(30),
});

export async function createSignatureRequestAction(
  _previous: CreateSignatureRequestState,
  formData: FormData,
): Promise<CreateSignatureRequestState> {
  const input = createSignatureRequestInputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    documentVersionId: formData.get("documentVersionId"),
    title: formData.get("title"),
    signerKind: formData.get("signerKind"),
    signerName: formData.get("signerName") || undefined,
    signerEmail: formData.get("signerEmail") || undefined,
    internalUserId: formData.get("internalUserId") || undefined,
    expiryDays: formData.get("expiryDays") ?? "7",
  });
  if (!input.success) return { error: "Vérifiez le document, le type de signataire et les informations demandées." };
  if (input.data.signerKind === "external" && (!input.data.signerName || !input.data.signerEmail)) {
    return { error: "Renseignez le nom et l'adresse e-mail du signataire externe." };
  }
  if (input.data.signerKind === "internal" && !input.data.internalUserId) {
    return { error: "Sélectionnez un membre actif de l'organisation." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { error: "Votre session a expiré. Reconnectez-vous." };

    const { data: membership } = await supabase.from("organization_memberships")
      .select("role,status")
      .eq("organization_id", input.data.organizationId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
      return { error: "Seuls les responsables de l'organisation peuvent demander une signature." };
    }

    const [{ data: document }, { data: version }] = await Promise.all([
      supabase.from("documents").select("id,status,archived_at")
        .eq("id", input.data.documentId)
        .eq("organization_id", input.data.organizationId)
        .maybeSingle(),
      supabase.from("document_versions").select("id,storage_path,checksum_sha256")
        .eq("id", input.data.documentVersionId)
        .eq("document_id", input.data.documentId)
        .eq("organization_id", input.data.organizationId)
        .maybeSingle(),
    ]);
    if (!document || document.status !== "active" || document.archived_at || !version) {
      return { error: "Le document ou la version sélectionnée n'est plus disponible pour signature." };
    }

    const { data: sourceFile, error: downloadError } = await supabase.storage
      .from("pactora-private-documents")
      .download(version.storage_path);
    if (downloadError || !sourceFile) return { error: "Impossible de lire la version source dans le coffre privé." };

    const documentDigest = sha256Hex(new Uint8Array(await sourceFile.arrayBuffer()));
    if (version.checksum_sha256 && version.checksum_sha256 !== documentDigest) {
      return { error: "L'empreinte du fichier ne correspond plus à la version enregistrée. Signature bloquée." };
    }

    let signerPayload: Record<string, string>;
    let signingToken: string | null = null;
    let successMessage: string;
    if (input.data.signerKind === "external") {
      signingToken = createSigningToken();
      signerPayload = {
        kind: "external",
        name: input.data.signerName!,
        email: input.data.signerEmail!.toLowerCase(),
        token_hash: hashSigningToken(signingToken),
      };
      successMessage = "Demande créée. Copiez le lien secret maintenant : il ne sera pas affiché une seconde fois.";
    } else {
      const selectedUserId = input.data.internalUserId!;
      const { data: selectedMembership } = await supabase.from("organization_memberships")
        .select("user_id,status")
        .eq("organization_id", input.data.organizationId)
        .eq("user_id", selectedUserId)
        .maybeSingle();
      if (selectedMembership?.status !== "active") return { error: "Ce membre n'appartient plus à l'organisation active." };

      const admin = createSupabaseAdminClient();
      const [{ data: profile }, userResult] = await Promise.all([
        admin.from("profiles").select("display_name").eq("user_id", selectedUserId).maybeSingle(),
        admin.auth.admin.getUserById(selectedUserId),
      ]);
      const selectedUser = userResult.data.user;
      if (userResult.error || !selectedUser?.email) return { error: "L'adresse du membre sélectionné est indisponible." };
      const metadataName = selectedUser.user_metadata?.full_name;
      const signerName = profile?.display_name?.trim()
        || (typeof metadataName === "string" ? metadataName : "")
        || selectedUser.email;
      signerPayload = {
        kind: "internal",
        user_id: selectedUserId,
        name: signerName,
        email: selectedUser.email.toLowerCase(),
      };
      successMessage = "Demande créée. Le membre devra se connecter à son compte Pactora pour signer.";
    }

    const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_URL
      ? "https://" + process.env.VERCEL_URL
      : process.env.NODE_ENV === "production" ? "" : "http://localhost:3000");
    let origin: string | null = null;
    if (configuredOrigin) {
      try { origin = new URL(configuredOrigin).origin; }
      catch { if (signingToken) return { error: "L'URL publique de Pactora est invalide. Vérifiez sa configuration." }; }
    }
    if (signingToken && !origin) return { error: "L'URL publique de Pactora doit être configurée avant de créer un lien externe." };

    const expiresAt = new Date(Date.now() + input.data.expiryDays * 24 * 60 * 60 * 1000).toISOString();
    const { data: requestId, error: requestError } = await supabase.rpc("create_signature_request", {
      target_organization_id: input.data.organizationId,
      target_document_id: input.data.documentId,
      target_document_version_id: input.data.documentVersionId,
      target_document_sha256: documentDigest,
      target_title: input.data.title,
      target_expires_at: expiresAt,
      target_signers: [signerPayload],
    });
    if (requestError || !requestId) return { error: "La demande n'a pas pu être créée. Vérifiez les droits et réessayez." };

    revalidatePath("/app/" + input.data.organizationId + "/files/" + input.data.documentId);
    const signingPath = signingToken
      ? "/sign/" + signingToken
      : "/app/" + input.data.organizationId + "/signatures/" + requestId + "/sign";
    return { success: successMessage, signingUrl: (origin ?? "") + signingPath };
  } catch {
    return { error: "Une erreur sécurisée a empêché la création de la demande. Réessayez." };
  }
}
