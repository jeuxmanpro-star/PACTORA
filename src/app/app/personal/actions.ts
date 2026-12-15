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

  // Version metadata and its checksum are written only with the server-role client.
  // Authenticated clients deliberately have no INSERT grant on this immutable ledger.
  let versionSaved = false;
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("personal_document_versions").insert({
      id: versionId,
      document_id: document.id,
      owner_user_id: auth.user.id,
      version_number: 1,
      storage_path: storagePath,
      original_filename: metadata.data.originalFilename,
      mime_type: metadata.data.mimeType,
      byte_size: metadata.data.byteSize,
      checksum_sha256: sha256Hex(bytes),
    });
    versionSaved = !error;
  } catch {
    versionSaved = false;
  }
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
