"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sha256Hex } from "@/lib/document-checksum";
import {
  MAX_DOCUMENT_BYTES,
  buildPersonalDocumentStoragePath,
  hasExpectedDocumentSignature,
  personalDocumentCategorySchema,
  personalDocumentDescriptionSchema,
  personalDocumentExpirySchema,
  personalDocumentTitleSchema,
} from "@/lib/personal-document";
import { documentUploadMetadataSchema } from "@/lib/document";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

async function registerPersonalDocumentVersion(input: {
  ownerUserId: string;
  documentId: string;
  versionId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  checksumSha256: string;
}): Promise<boolean> {
  try {
    const { error } = await createSupabaseAdminClient().rpc("register_personal_document_version", {
      p_owner_user_id: input.ownerUserId,
      p_document_id: input.documentId,
      p_version_id: input.versionId,
      p_storage_path: input.storagePath,
      p_original_filename: input.originalFilename,
      p_mime_type: input.mimeType,
      p_byte_size: input.byteSize,
      p_checksum_sha256: input.checksumSha256,
    });
    return !error;
  } catch {
    return false;
  }
}

export interface PersonalDocumentActionState {
  error?: string;
  success?: string;
  documentId?: string;
}

export async function uploadPersonalDocumentAction(
  _previous: PersonalDocumentActionState,
  formData: FormData,
): Promise<PersonalDocumentActionState> {
  const title = personalDocumentTitleSchema.safeParse(formData.get("title"));
  const category = personalDocumentCategorySchema.safeParse(formData.get("category"));
  const description = personalDocumentDescriptionSchema.safeParse(
    String(formData.get("description") ?? "").trim() || undefined,
  );
  const expiresOn = personalDocumentExpirySchema.safeParse(String(formData.get("expiresOn") ?? ""));
  const file = formData.get("file");
  if (!title.success || !category.success || !description.success || !expiresOn.success || !(file instanceof File)) {
    return { error: "Vérifiez le titre, la catégorie, la date et le fichier sélectionné." };
  }
  if (file.size > MAX_DOCUMENT_BYTES) return { error: "Le fichier dépasse la limite de 50 Mio." };
  const metadata = documentUploadMetadataSchema.safeParse({
    originalFilename: file.name,
    mimeType: file.type,
    byteSize: file.size,
  });
  if (!metadata.success) return { error: "Format ou nom de fichier non autorisé." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedDocumentSignature(metadata.data.mimeType, bytes)) {
    return { error: "Le contenu réel du fichier ne correspond pas au format déclaré." };
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: document, error: insertError } = await supabase.from("personal_documents").insert({
    owner_user_id: auth.user.id,
    title: title.data,
    category: category.data,
    description: description.data || null,
    expires_on: expiresOn.data || null,
  }).select("id").single();
  if (insertError || !document) return { error: "Impossible de créer le dossier personnel." };

  const versionId = crypto.randomUUID();
  const storagePath = buildPersonalDocumentStoragePath({
    userId: auth.user.id,
    documentId: document.id,
    versionId,
    filename: metadata.data.originalFilename,
  });
  const { error: uploadError } = await supabase.storage
    .from("pactora-personal-documents")
    .upload(storagePath, file, { contentType: metadata.data.mimeType, upsert: false });
  if (uploadError) {
    await supabase.from("personal_documents")
      .update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id);
    return { error: "Le fichier n'a pas été téléversé. Le dossier incomplet a été archivé." };
  }

  // Only trusted server code may submit the digest and immutable version metadata.
  const versionSaved = await registerPersonalDocumentVersion({
    ownerUserId: auth.user.id,
    documentId: document.id,
    versionId,
    storagePath,
    originalFilename: metadata.data.originalFilename,
    mimeType: metadata.data.mimeType,
    byteSize: metadata.data.byteSize,
    checksumSha256: sha256Hex(bytes),
  });
  if (!versionSaved) {
    try {
      await createSupabaseAdminClient().storage.from("pactora-personal-documents").remove([storagePath]);
    } catch {
      // Keep the record archived if privileged orphan cleanup is not configured.
    }
    await supabase.from("personal_documents")
      .update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id);
    return { error: "Le fichier a été reçu mais son enregistrement sécurisé a échoué. Le dossier a été archivé." };
  }
  revalidatePath("/app/personal");
  return { success: "Document ajouté à votre espace personnel privé.", documentId: document.id };
}


export async function uploadPersonalDocumentVersionAction(
  documentId: string,
  _previous: PersonalDocumentActionState,
  formData: FormData,
): Promise<PersonalDocumentActionState> {
  const parsedDocumentId = z.string().uuid().safeParse(documentId);
  const file = formData.get("file");
  if (!parsedDocumentId.success || !(file instanceof File)) {
    return { error: "Document ou fichier invalide." };
  }
  if (file.size > MAX_DOCUMENT_BYTES) return { error: "Le fichier dépasse la limite de 50 Mio." };

  const metadata = documentUploadMetadataSchema.safeParse({
    originalFilename: file.name,
    mimeType: file.type,
    byteSize: file.size,
  });
  if (!metadata.success) return { error: "Format ou nom de fichier non autorisé." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedDocumentSignature(metadata.data.mimeType, bytes)) {
    return { error: "Le contenu réel du fichier ne correspond pas au format déclaré." };
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: document } = await supabase.from("personal_documents")
    .select("id,status")
    .eq("id", parsedDocumentId.data)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (!document || document.status !== "active") {
    return { error: "Ce document est introuvable ou archivé." };
  }

  const versionId = crypto.randomUUID();
  const storagePath = buildPersonalDocumentStoragePath({
    userId: auth.user.id,
    documentId: document.id,
    versionId,
    filename: metadata.data.originalFilename,
  });
  const { error: uploadError } = await supabase.storage
    .from("pactora-personal-documents")
    .upload(storagePath, file, { contentType: metadata.data.mimeType, upsert: false });
  if (uploadError) return { error: "Le nouveau fichier n'a pas pu être téléversé." };

  // Only trusted server code may submit the digest and immutable version metadata.
  const versionSaved = await registerPersonalDocumentVersion({
    ownerUserId: auth.user.id,
    documentId: document.id,
    versionId,
    storagePath,
    originalFilename: metadata.data.originalFilename,
    mimeType: metadata.data.mimeType,
    byteSize: metadata.data.byteSize,
    checksumSha256: sha256Hex(bytes),
  });
  if (!versionSaved) {
    try {
      await createSupabaseAdminClient().storage.from("pactora-personal-documents").remove([storagePath]);
    } catch {
      // Keep any unregistered object private; privileged cleanup can reconcile it later.
    }
    return { error: "Le fichier a été reçu mais la nouvelle version n'a pas pu être enregistrée." };
  }

  revalidatePath("/app/personal");
  revalidatePath(`/app/personal/${document.id}`);
  return { success: "Nouvelle version enregistrée et conservée dans l'historique.", documentId: document.id };
}

const lifecycleSchema = z.object({ documentId: z.string().uuid(), intent: z.enum(["archive","restore"]) });

export async function updatePersonalDocumentLifecycleAction(formData: FormData) {
  const parsed = lifecycleSchema.safeParse({
    documentId: formData.get("documentId"),
    intent: formData.get("intent"),
  });
  if (!parsed.success) return;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;
  const update = parsed.data.intent === "archive"
    ? { status: "archived", archived_at: new Date().toISOString() }
    : { status: "active", archived_at: null };
  await supabase.from("personal_documents").update(update)
    .eq("id", parsed.data.documentId)
    .eq("owner_user_id", auth.user.id);
  revalidatePath("/app/personal");
  revalidatePath(`/app/personal/${parsed.data.documentId}`);
}
