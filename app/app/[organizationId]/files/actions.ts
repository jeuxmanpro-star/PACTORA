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
    const { error: archiveError } = await supabase.from("documents")
      .update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId.data);
    return { error: archiveError
      ? "Le téléversement a échoué. Le dossier temporaire n’a pas pu être archivé automatiquement."
      : "Le téléversement a échoué ; le dossier temporaire a été archivé." };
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
    const { error: cleanupError } = await supabase.storage.from("pactora-private-documents").remove([storagePath]);
    const { error: archiveError } = await supabase.from("documents")
      .update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId.data);
    if (cleanupError || archiveError) {
      return { error: "L’inscription de la première version a échoué. Le nettoyage du fichier ou l’archivage du dossier nécessite une vérification." };
    }
    return { error: "L’inscription de la première version a échoué ; le fichier temporaire a été supprimé et le dossier archivé." };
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

    const expectedVersionId = z.string().uuid().safeParse(formData.get("expectedVersionId"));
    if (!expectedVersionId.success) {
      return { error: "La version de départ est absente. Rechargez le document depuis le coffre avant de l’enregistrer." };
    }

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

    const rpcClient = supabase as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{
        data: unknown;
        error: { code?: string; message?: string } | null;
      }>;
    };
    const checksum = sha256Hex(bytes);
    const { data: registration, error: versionError } = await rpcClient.rpc("register_docx_document_version_atomic", {
      p_document_id: documentId.data,
      p_organization_id: organizationId.data,
      p_version_id: versionId,
      p_expected_version_id: expectedVersionId.data,
      p_storage_path: storagePath,
      p_original_filename: metadata.data.originalFilename,
      p_byte_size: metadata.data.byteSize,
      p_checksum_sha256: checksum,
    });

    let versionNumber: number | undefined;
    if (!versionError) {
      const registered = Array.isArray(registration) ? registration[0] : registration;
      const parsed = z.object({ version_number: z.number().int().positive() }).safeParse(registered);
      if (parsed.success) versionNumber = parsed.data.version_number;
    }

    if (versionError || !versionNumber) {
      // A response can be lost after Postgres committed; confirm by immutable id.
      const { data: confirmed, error: confirmationError } = await supabase.from("document_versions")
        .select("version_number,storage_path,checksum_sha256")
        .eq("id", versionId).eq("document_id", documentId.data)
        .eq("organization_id", organizationId.data).maybeSingle();

      if (confirmed?.storage_path === storagePath && confirmed.checksum_sha256 === checksum) {
        versionNumber = confirmed.version_number;
      } else if (confirmationError) {
        return { error: "L’enregistrement est en cours de confirmation. Le fichier est conservé dans le coffre ; actualisez l’historique avant de réessayer." };
      } else {
        const { error: cleanupError } = await supabase.storage.from("pactora-private-documents").remove([storagePath]);
        if (cleanupError) {
          return { error: versionError?.code === "40001"
            ? "Une autre personne a enregistré une version entre-temps. Rechargez le document ; le fichier temporaire n’a pas pu être nettoyé automatiquement."
            : "L’inscription a échoué et le fichier temporaire n’a pas pu être nettoyé automatiquement." };
        }
        if (versionError?.code === "40001") {
          return { error: "Une autre personne a enregistré une version depuis votre ouverture. Rechargez la dernière version avant de modifier à nouveau." };
        }
        return { error: "La nouvelle version n’a pas pu être inscrite dans l’historique. Le fichier temporaire a été supprimé." };
      }
    }

    revalidatePath(`/app/${organizationId.data}/files`);
    revalidatePath(`/app/${organizationId.data}/files/${documentId.data}`);
    return { success: `Version ${versionNumber} enregistrée. La version précédente est conservée.`, versionId, versionNumber };
  } catch {
    return { error: "L’enregistrement de la nouvelle version a échoué." };
  }
}


export interface RestoreDocumentVersionState { error?: string; success?: string; versionId?: string; versionNumber?: number; }

export async function restoreDocumentVersionAction(formData: FormData): Promise<RestoreDocumentVersionState> {
  const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  const sourceVersionId = z.string().uuid().safeParse(formData.get("sourceVersionId"));
  const expectedLatestVersionId = z.string().uuid().safeParse(formData.get("expectedLatestVersionId"));
  if (!organizationId.success || !documentId.success || !sourceVersionId.success || !expectedLatestVersionId.success) {
    return { error: "Informations de restauration invalides. Rechargez l’historique du document." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

    const { data: membership, error: membershipError } = await supabase.from("organization_memberships")
      .select("role,status").eq("organization_id", organizationId.data).eq("user_id", auth.user.id).maybeSingle();
    if (membershipError || membership?.status !== "active" ||
        !["owner", "admin", "manager", "member"].includes(membership.role)) {
      return { error: "Vous ne pouvez pas restaurer les documents de cette organisation." };
    }

    const { data: document, error: documentError } = await supabase.from("documents")
      .select("id,status,archived_at").eq("id", documentId.data)
      .eq("organization_id", organizationId.data).maybeSingle();
    if (documentError || !document || document.status !== "active" || document.archived_at) {
      return { error: "Ce document est introuvable ou archivé." };
    }

    const [{ data: source, error: sourceError }, { data: latest, error: latestError }] = await Promise.all([
      supabase.from("document_versions")
        .select("id,version_number,storage_path,original_filename,mime_type,byte_size,checksum_sha256")
        .eq("id", sourceVersionId.data).eq("document_id", documentId.data)
        .eq("organization_id", organizationId.data).maybeSingle(),
      supabase.from("document_versions")
        .select("id,version_number,mime_type")
        .eq("document_id", documentId.data).eq("organization_id", organizationId.data)
        .order("version_number", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (sourceError || !source || source.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        !source.original_filename.toLowerCase().endsWith(".docx") ||
        !source.checksum_sha256 || Number(source.byte_size) < 1 || Number(source.byte_size) > 25 * 1024 * 1024) {
      return { error: "La version sélectionnée n’est pas une version Word vérifiable." };
    }
    if (latestError || !latest || latest.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      return { error: "L’historique a changé depuis son ouverture. Rechargez la page avant de restaurer." };
    }
    if (source.id === latest.id) {
      return { error: "Cette version est déjà la version courante. Choisissez une version antérieure dans l’historique." };
    }
    if (latest.id !== expectedLatestVersionId.data) {
      return { error: "L’historique a changé depuis son ouverture. Rechargez la page avant de restaurer." };
    }

    const canonicalSourcePath = buildDocumentStoragePath({
      organizationId: organizationId.data,
      documentId: documentId.data,
      versionId: source.id,
      filename: source.original_filename,
    });
    if (source.storage_path !== canonicalSourcePath) {
      return { error: "Le chemin de stockage de cette version ne correspond pas au registre du coffre. Restauration bloquée." };
    }

    const { data: sourceFile, error: downloadError } = await supabase.storage
      .from("pactora-private-documents").download(source.storage_path);
    if (downloadError || !sourceFile) return { error: "La version source est indisponible dans le coffre privé." };
    if (sourceFile.size !== Number(source.byte_size) || sourceFile.size > 25 * 1024 * 1024) {
      return { error: "La taille de la version source ne correspond pas à son registre." };
    }

    const bytes = new Uint8Array(await sourceFile.arrayBuffer());
    const checksum = sha256Hex(bytes);
    if (checksum !== source.checksum_sha256 || !hasExpectedDocumentSignature("application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes)) {
      return { error: "La version source a échoué au contrôle d’intégrité SHA-256 ou au contrôle DOCX." };
    }

    const versionId = crypto.randomUUID();
    const storagePath = buildDocumentStoragePath({
      organizationId: organizationId.data,
      documentId: documentId.data,
      versionId,
      filename: source.original_filename,
    });
    const restoredFile = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const { error: uploadError } = await supabase.storage.from("pactora-private-documents")
      .upload(storagePath, restoredFile, { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: false, cacheControl: "0" });
    if (uploadError) return { error: "Impossible de déposer la copie restaurée dans le coffre privé." };

    const rpcClient = supabase as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{
        data: unknown;
        error: { code?: string; message?: string } | null;
      }>;
    };
    const { data: registration, error: registrationError } = await rpcClient.rpc("register_docx_document_restore_atomic", {
      p_document_id: documentId.data,
      p_organization_id: organizationId.data,
      p_source_version_id: sourceVersionId.data,
      p_expected_latest_version_id: expectedLatestVersionId.data,
      p_version_id: versionId,
      p_storage_path: storagePath,
      p_original_filename: source.original_filename,
      p_byte_size: bytes.byteLength,
      p_checksum_sha256: checksum,
    });

    let versionNumber: number | undefined;
    if (!registrationError) {
      const registered = Array.isArray(registration) ? registration[0] : registration;
      const parsed = z.object({ version_number: z.number().int().positive() }).safeParse(registered);
      if (parsed.success) versionNumber = parsed.data.version_number;
    }

    if (registrationError || !versionNumber) {
      const { data: confirmed, error: confirmationError } = await supabase.from("document_versions")
        .select("version_number,storage_path,checksum_sha256,restored_from_version_id")
        .eq("id", versionId).eq("document_id", documentId.data)
        .eq("organization_id", organizationId.data).maybeSingle();
      if (confirmed?.storage_path === storagePath && confirmed.checksum_sha256 === checksum &&
          confirmed.restored_from_version_id === sourceVersionId.data) {
        versionNumber = confirmed.version_number;
      } else if (confirmationError) {
        return { error: "La restauration est en cours de confirmation. Le fichier est conservé ; actualisez l’historique avant de réessayer." };
      } else {
        const { error: cleanupError } = await supabase.storage.from("pactora-private-documents").remove([storagePath]);
        if (cleanupError) {
          return { error: registrationError?.code === "40001"
            ? "Une autre version a été enregistrée entre-temps. Le fichier temporaire n’a pas pu être nettoyé automatiquement."
            : "La restauration a échoué et le fichier temporaire nécessite un nettoyage manuel." };
        }
        if (registrationError?.code === "40001") {
          return { error: "Le document a changé pendant la restauration. Rechargez l’historique puis recommencez." };
        }
        return { error: "La restauration n’a pas pu être inscrite dans l’historique ; le fichier temporaire a été supprimé." };
      }
    }

    revalidatePath(`/app/${organizationId.data}/files`);
    revalidatePath(`/app/${organizationId.data}/files/${documentId.data}`);
    return {
      success: `La version ${source.version_number} a été restaurée comme nouvelle version ${versionNumber}. Les versions précédentes restent intactes.`,
      versionId,
      versionNumber,
    };
  } catch {
    return { error: "La restauration a échoué. Aucune ancienne version n’est écrasée." };
  }
}
