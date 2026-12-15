"use server";

import { createHash } from "node:crypto";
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
import { inspectPdfUpload } from "@/lib/signature-pdf-upload";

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

  let checksumSha256: string;
  if (metadata.data.mimeType === "application/pdf") {
    try {
      checksumSha256 = inspectPdfUpload({
        fileName: metadata.data.originalFilename,
        contentType: metadata.data.mimeType,
        bytes: signatureBytes,
      }).sha256;
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Le fichier PDF a été refusé." };
    }
  } else {
    checksumSha256 = createHash("sha256").update(signatureBytes).digest("hex");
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
    checksum_sha256: checksumSha256,
    created_by: auth.user.id,
  });

  if (versionError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() }).eq("id", document.id);
    return { error: "Le fichier a été reçu mais son enregistrement sécurisé a échoué. Le dossier a été archivé pour éviter un accès incohérent." };
  }

  revalidatePath(`/app/${organizationId.data}/files`);
  return { success: "Document téléversé dans le coffre privé.", documentId: document.id };
}
