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
import { headers } from "next/headers";

const signatureRequestSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  signers: z.array(z.object({
    name: z.string().trim().min(2).max(120),
    email: z.email().max(254),
  })).min(1).max(10),
  expiresInDays: z.coerce.number().int().min(1).max(30),
});

export interface SignatureRequestState {
  error?: string;
  success?: string;
  invitationLinks?: Array<{ name: string; email: string; url: string }>;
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
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paramètres de signature invalides." };\n  const normalizedEmails = parsed.data.signers.map((signer) => signer.email.trim().toLowerCase());\n  if (new Set(normalizedEmails).size !== normalizedEmails.length) return { error: "Chaque signataire doit avoir une adresse e-mail différente." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const headerStore = await headers();
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  const forwardedHost = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const forwardedProto = headerStore.get("x-forwarded-proto");
  let origin = configuredOrigin;
  if (!origin && forwardedHost) {
    const protocol = forwardedProto === "http" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(forwardedHost)
      ? "http"
      : "https";
    origin = `${protocol}://${forwardedHost}`;
  }
  if (!origin) {
    return { error: "Impossible de déterminer l'URL publique. Configurez NEXT_PUBLIC_APP_URL avant de créer la demande." };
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

  const headerStore = await headers();
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
  const forwardedHost = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  const forwardedProto = headerStore.get("x-forwarded-proto");
  let origin = configuredOrigin;
  if (!origin && forwardedHost) {
    const protocol = forwardedProto === "http" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(forwardedHost)
      ? "http"
      : "https";
    origin = `${protocol}://${forwardedHost}`;
  }
  if (!origin) {
    return { error: "Demande créée, mais l'URL publique est indisponible. Configurez NEXT_PUBLIC_APP_URL avant de distribuer les invitations." };
  }

  return {
    success: "Demande créée. Copiez immédiatement chaque lien : Pactora ne conserve que son empreinte sécurisée.",
    invitationLinks: invitationLinks.map((signer) => ({
      name: signer.name,
      email: signer.email,
      url: new URL(`/sign/${signer.token}`, origin).toString(),
    })),
  };
}
