"use server";

import { revalidatePath } from "next/cache";
import { sha256Hex } from "../../../../lib/document-checksum";
import { z } from "zod";
import {
  MAX_DOCUMENT_BYTES,
  buildDocumentStoragePath,
  documentTitleSchema,
  documentTypeSchema,
  documentUploadMetadataSchema,
  hasExpectedDocumentSignature,
} from "../../../../lib/document";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";

export interface UploadDocumentState { error?: string; success?: string; documentId?: string; versionId?: string; versionNumber?: number; }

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

  try {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership, error: membershipError } = await supabase.from("organization_memberships")
    .select("role, status").eq("organization_id", organizationId.data).eq("user_id", auth.user.id).maybeSingle();
  if (membershipError || !membership || membership.status !== "active" || !["owner", "admin", "manager", "member"].includes(membership.role)) {
    return { error: "Vous ne disposez pas des droits nécessaires pour téléverser ce document." };
  }

  const signatureBytes = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedDocumentSignature(metadata.data.mimeType, signatureBytes)) {
    return { error: "Le contenu du fichier ne correspond pas à son type déclaré." };
  }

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
    return { error: "Le fichier n'a pas été téléversé. Un dossier incomplet peut nécessiter une vérification." };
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
    return { error: "Le fichier a été reçu mais son enregistrement sécurisé a échoué. Un dossier incomplet peut nécessiter une vérification." };
  }

  revalidatePath(`/app/${organizationId.data}/files`);
  return { success: "Document téléversé dans le coffre privé.", documentId: document.id, versionId, versionNumber: 1 };
  } catch {
    return { error: "Le téléversement a été interrompu. Un dossier incomplet peut nécessiter une vérification avant de réessayer." };
  }
}


export interface SaveDocumentVersionState { error?: string; success?: string; versionId?: string; versionNumber?: number; }

export async function saveDocumentVersionAction(
  _previous: SaveDocumentVersionState,
  formData: FormData,
): Promise<SaveDocumentVersionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  const file = formData.get("file");
  if (!organizationId.success || !documentId.success || !(file instanceof File)) {
    return { error: "Document ou fichier invalide." };
  }
  if (file.size <= 0 || file.size > 25 * 1024 * 1024) {
    return { error: "Le fichier Word doit peser entre 1 octet et 25 Mo." };
  }
  const metadata = documentUploadMetadataSchema.safeParse({
    originalFilename: file.name,
    mimeType: file.type || "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    byteSize: file.size,
  });
  if (!metadata.success || metadata.data.mimeType !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      !metadata.data.originalFilename.toLowerCase().endsWith(".docx")) {
    return { error: "Seuls les documents Word .docx sont acceptés pour cette opération." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

    const { data: membership, error: membershipError } = await supabase.from("organization_memberships")
      .select("role,status").eq("organization_id", organizationId.data).eq("user_id", auth.user.id).maybeSingle();
    if (membershipError || membership?.status !== "active" ||
        !["owner", "admin", "manager", "member"].includes(membership.role)) {
      return { error: "Vous ne pouvez pas modifier les documents de cette organisation." };
    }

    const { data: document, error: documentError } = await supabase.from("documents")
      .select("id,status,archived_at").eq("id", documentId.data)
      .eq("organization_id", organizationId.data).maybeSingle();
    if (documentError || !document || document.status !== "active" || document.archived_at) {
      return { error: "Ce document est introuvable ou archivé." };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!hasExpectedDocumentSignature(metadata.data.mimeType, bytes)) {
      return { error: "Le contenu du fichier ne correspond pas à un document Word valide." };
    }

    const { data: latest, error: latestError } = await supabase.from("document_versions")
      .select("version_number").eq("document_id", documentId.data)
      .eq("organization_id", organizationId.data).order("version_number", { ascending: false }).limit(1).maybeSingle();
    if (latestError) return { error: "Impossible de lire l’historique des versions." };
    const versionNumber = (latest?.version_number ?? 0) + 1;
    const versionId = crypto.randomUUID();
    const storagePath = buildDocumentStoragePath({
      organizationId: organizationId.data,
      documentId: documentId.data,
      versionId,
      filename: metadata.data.originalFilename,
    });

    const { error: uploadError } = await supabase.storage.from("pactora-private-documents")
      .upload(storagePath, file, { contentType: metadata.data.mimeType, upsert: false, cacheControl: "0" });
    if (uploadError) return { error: "Impossible de déposer la nouvelle version dans le coffre privé." };

    const { error: versionError } = await supabase.from("document_versions").insert({
      id: versionId,
      document_id: documentId.data,
      organization_id: organizationId.data,
      version_number: versionNumber,
      storage_path: storagePath,
      original_filename: metadata.data.originalFilename,
      mime_type: metadata.data.mimeType,
      byte_size: metadata.data.byteSize,
      checksum_sha256: sha256Hex(bytes),
      created_by: auth.user.id,
    });
    if (versionError) {
      return { error: "Le fichier a été téléversé, mais son inscription dans l’historique a échoué. Réessayez après vérification du coffre." };
    }

    revalidatePath(`/app/${organizationId.data}/files`);
    revalidatePath(`/app/${organizationId.data}/files/${documentId.data}`);
    return { success: `Version ${versionNumber} enregistrée. La version précédente est conservée.`, versionId, versionNumber };
  } catch {
    return { error: "L’enregistrement de la nouvelle version a échoué." };
  }
}
