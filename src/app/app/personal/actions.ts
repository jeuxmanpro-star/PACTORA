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


export type PersonalDocumentDeletionState = { error?: string; success?: string };

export async function deletePersonalDocumentPermanentlyAction(
  _previous: PersonalDocumentDeletionState,
  formData: FormData,
): Promise<PersonalDocumentDeletionState> {
  const parsedDocumentId = z.string().uuid().safeParse(formData.get("documentId"));
  if (!parsedDocumentId.success) return { error: "Identifiant de document invalide." };

  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous avant de supprimer ce document." };

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return { error: "Le service de suppression sécurisée n’est pas configuré." }; }

  const { data: prepared, error: prepareError } = await admin.rpc("prepare_personal_document_deletion", {
    p_owner_user_id: auth.user.id,
    p_document_id: parsedDocumentId.data,
  });
  if (prepareError || !prepared || typeof prepared !== "object" || !("storage_paths" in prepared)) {
    return { error: "La suppression n’a pas pu être préparée. Aucun fichier n’a été supprimé." };
  }

  const pathsResult = z.array(z.string().min(1)).max(10_000).safeParse(
    (prepared as { storage_paths: unknown }).storage_paths,
  );
  if (!pathsResult.success || pathsResult.data.some((path) =>
    !path.startsWith(`${auth.user.id}/${parsedDocumentId.data}/`) ||
    path.split("/").length !== 4 ||
    path.split("/").some((segment) => !segment || segment === "." || segment === "..")
  )) {
    return { error: "Le registre de fichiers est incohérent. La suppression est suspendue par sécurité." };
  }

  const bucket = admin.storage.from("pactora-personal-documents");
  for (let offset = 0; offset < pathsResult.data.length; offset += 100) {
    const batch = pathsResult.data.slice(offset, offset + 100);
    const { error: removeError } = await bucket.remove(batch);
    if (removeError) {
      return { error: "La suppression des fichiers est partielle. Les liens sont déjà révoqués ; relancez la suppression pour terminer le nettoyage." };
    }
  }

  const { error: completeError } = await admin.rpc("complete_personal_document_deletion", {
    p_owner_user_id: auth.user.id,
    p_document_id: parsedDocumentId.data,
  });
  if (completeError) {
    return { error: "Les fichiers ont été nettoyés, mais la confirmation finale a échoué. Relancez la suppression pour vérifier et finaliser le dossier." };
  }

  revalidatePath("/app/personal");
  revalidatePath(`/app/personal/${parsedDocumentId.data}`);
  revalidatePath("/app/personal/reminders");
  revalidatePath("/app/personal/trash");
  return { success: "Document supprimé définitivement. Les liens de partage sont révoqués et la trace minimale de suppression est conservée." };
}


export type PersonalIntegrityCheckState = {
  error?: string;
  success?: string;
  warning?: string;
  result?: "verified" | "checksum_mismatch" | "size_mismatch" | "storage_error";
  checkedAt?: string;
};

export async function verifyPersonalDocumentVersionAction(
  _previous: PersonalIntegrityCheckState,
  formData: FormData,
): Promise<PersonalIntegrityCheckState> {
  const parsed = z.object({
    documentId: z.string().uuid(),
    versionId: z.string().uuid(),
  }).safeParse({
    documentId: formData.get("documentId"),
    versionId: formData.get("versionId"),
  });
  if (!parsed.success) return { error: "Document ou version invalide." };

  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous pour vérifier cette version." };

  const { data: version, error: versionError } = await session.from("personal_document_versions")
    .select("id,document_id,owner_user_id,storage_path,byte_size,checksum_sha256")
    .eq("id", parsed.data.versionId)
    .eq("document_id", parsed.data.documentId)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (versionError || !version) return { error: "Cette version est introuvable dans votre coffre." };

  const { data: document } = await session.from("personal_documents")
    .select("id,status")
    .eq("id", version.document_id)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (!document || !["active", "archived"].includes(document.status)) {
    return { error: "Ce document n'est pas disponible pour une vérification." };
  }

  const segments = version.storage_path.split("/");
  if (
    segments.length !== 4 ||
    segments[0] !== auth.user.id ||
    segments[1] !== document.id ||
    segments[2] !== version.id ||
    segments.some((segment: string) => !segment || segment === "." || segment === "..")
  ) {
    return { error: "Le chemin de stockage ne correspond pas à cette version. Vérification suspendue." };
  }

  let admin;
  try { admin = createSupabaseAdminClient(); }
  catch { return { error: "Le service de vérification sécurisée n'est pas configuré." }; }

  let result: PersonalIntegrityCheckState["result"] = "storage_error";
  let actualChecksum: string | null = null;
  let actualByteSize: number | null = null;
  try {
    const { data: storedFile, error: storageError } = await admin.storage
      .from("pactora-personal-documents")
      .download(version.storage_path);
    if (!storageError && storedFile) {
      actualByteSize = storedFile.size;
      if (storedFile.size !== version.byte_size) {
        result = "size_mismatch";
      } else {
        const bytes = new Uint8Array(await storedFile.arrayBuffer());
        actualChecksum = sha256Hex(bytes);
        result = actualChecksum === version.checksum_sha256 ? "verified" : "checksum_mismatch";
      }
    }
  } catch {
    result = "storage_error";
    actualChecksum = null;
    actualByteSize = null;
  }

  const checkedAt = new Date().toISOString();
  const { error: ledgerError } = await admin.from("personal_document_integrity_checks").insert({
    owner_user_id: auth.user.id,
    document_id: document.id,
    version_id: version.id,
    result,
    expected_checksum_sha256: version.checksum_sha256,
    actual_checksum_sha256: actualChecksum,
    expected_byte_size: version.byte_size,
    actual_byte_size: actualByteSize,
    checked_at: checkedAt,
  });
  if (ledgerError) {
    if (ledgerError.message.toLowerCase().includes("checked recently")) {
      return { error: "Cette version vient d’être vérifiée. Attendez 30 secondes avant un nouveau contrôle." };
    }
    return { error: "Le résultat a été calculé, mais son journal sécurisé n'a pas pu être enregistré." };
  }

  revalidatePath(`/app/personal/${document.id}`);
  if (result === "verified") {
    return { success: "Intégrité confirmée : taille et empreinte SHA-256 correspondent à la version enregistrée.", result, checkedAt };
  }
  const messages = {
    checksum_mismatch: "ALERTE : l'empreinte SHA-256 du fichier ne correspond plus à l'empreinte immuable enregistrée.",
    size_mismatch: "ALERTE : la taille du fichier stocké ne correspond plus à la taille enregistrée.",
    storage_error: "Le fichier n'a pas pu être relu depuis le stockage privé. Réessayez plus tard.",
  } as const;
  return { warning: messages[result], result, checkedAt };
}

export async function movePersonalDocumentToTrashAction(
  _previous: PersonalDocumentDeletionState,
  formData: FormData,
): Promise<PersonalDocumentDeletionState> {
  const parsed = z.string().uuid().safeParse(formData.get("documentId"));
  if (!parsed.success) return { error: "Identifiant de document invalide." };
  let session;
  try { session = await createSupabaseServerClient(); } catch { return { error: "Le coffre personnel est indisponible." }; }
  const { data: auth, error } = await session.auth.getUser();
  if (error || !auth.user) return { error: "Reconnectez-vous avant de déplacer ce document." };
  let admin;
  try { admin = createSupabaseAdminClient(); } catch { return { error: "Le service sécurisé est indisponible." }; }
  const { error: trashError } = await admin.rpc("trash_personal_document", {
    p_owner_user_id: auth.user.id,
    p_document_id: parsed.data,
  });
  if (trashError) return { error: "Le document n'a pas pu être déplacé dans la corbeille." };
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/trash");
  revalidatePath(`/app/personal/${parsed.data}`);
  revalidatePath("/app/personal/reminders");
  return { success: "Document déplacé dans la corbeille. Ses fichiers sont conservés pendant 30 jours et ses liens externes sont révoqués." };
}

export async function restorePersonalDocumentFromTrashAction(
  _previous: PersonalDocumentDeletionState,
  formData: FormData,
): Promise<PersonalDocumentDeletionState> {
  const parsed = z.string().uuid().safeParse(formData.get("documentId"));
  if (!parsed.success) return { error: "Identifiant de document invalide." };
  let session;
  try { session = await createSupabaseServerClient(); } catch { return { error: "Le coffre personnel est indisponible." }; }
  const { data: auth, error } = await session.auth.getUser();
  if (error || !auth.user) return { error: "Reconnectez-vous avant de restaurer ce document." };
  let admin;
  try { admin = createSupabaseAdminClient(); } catch { return { error: "Le service sécurisé est indisponible." }; }
  const { data: restoredStatus, error: restoreError } = await admin.rpc("restore_personal_document_from_trash", {
    p_owner_user_id: auth.user.id,
    p_document_id: parsed.data,
  });
  if (restoreError) return { error: "La restauration est impossible : le délai de 30 jours est peut-être expiré." };
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/trash");
  revalidatePath(`/app/personal/${parsed.data}`);
  return { success: restoredStatus === "archived" ? "Document restauré dans les archives." : "Document restauré dans votre coffre actif." };
}

export type PersonalDocumentMetadataState = { error?: string; success?: string };

export async function updatePersonalDocumentMetadataAction(
  documentId: string,
  _previous: PersonalDocumentMetadataState,
  formData: FormData,
): Promise<PersonalDocumentMetadataState> {
  const parsedId = z.string().uuid().safeParse(documentId);
  const title = personalDocumentTitleSchema.safeParse(formData.get("title"));
  const category = personalDocumentCategorySchema.safeParse(formData.get("category"));
  const description = personalDocumentDescriptionSchema.safeParse(
    String(formData.get("description") ?? "").trim() || undefined,
  );
  const expiresOn = personalDocumentExpirySchema.safeParse(String(formData.get("expiresOn") ?? ""));
  if (!parsedId.success || !title.success || !category.success || !description.success || !expiresOn.success) {
    return { error: "Vérifiez le titre, la catégorie, la note et la date d'expiration." };
  }
  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le coffre personnel est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous pour modifier ce document." };
  const { data: current, error: readError } = await session.from("personal_documents")
    .select("id,status,title,category,description,expires_on")
    .eq("id", parsedId.data)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (readError || !current || !["active", "archived"].includes(current.status)) {
    return { error: "Document introuvable ou indisponible. Aucun changement effectué." };
  }
  const update = { title: title.data, category: category.data, description: description.data || null, expires_on: expiresOn.data || null };
  const unchanged = current.title === update.title && current.category === update.category &&
    (current.description ?? null) === update.description && (current.expires_on ?? null) === update.expires_on;
  if (unchanged) return { success: "Aucune modification : les informations sont déjà à jour." };
  const { error: updateError } = await session.from("personal_documents").update(update)
    .eq("id", parsedId.data).eq("owner_user_id", auth.user.id).in("status", ["active", "archived"]);
  if (updateError) return { error: "La mise à jour a échoué. Vos versions et fichiers n'ont pas été modifiés." };
  revalidatePath("/app/personal");
  revalidatePath(`/app/personal/${parsedId.data}`);
  revalidatePath("/app/personal/reminders");
  return { success: "Informations mises à jour. L'historique conserve la trace de cette modification." };
}

const personalOrganizationNameSchema = z.string().trim().min(1).max(64);
const personalOrganizationColorSchema = z.enum(["slate","red","orange","amber","green","teal","blue","indigo","violet","pink"]);

export async function createPersonalFolderAction(formData: FormData): Promise<void> {
  const name = personalOrganizationNameSchema.safeParse(formData.get("name"));
  const color = personalOrganizationColorSchema.safeParse(formData.get("color"));
  if (!name.success || !color.success) return;
  const session = await createSupabaseServerClient();
  const { data: auth } = await session.auth.getUser();
  if (!auth.user) return;
  await session.from("personal_document_folders").insert({
    owner_user_id: auth.user.id, name: name.data, color: color.data,
  });
  revalidatePath("/app/personal/organize");
}

export async function createPersonalTagAction(formData: FormData): Promise<void> {
  const name = personalOrganizationNameSchema.max(32).safeParse(formData.get("name"));
  const color = personalOrganizationColorSchema.safeParse(formData.get("color"));
  if (!name.success || !color.success) return;
  const session = await createSupabaseServerClient();
  const { data: auth } = await session.auth.getUser();
  if (!auth.user) return;
  await session.from("personal_document_tags").insert({
    owner_user_id: auth.user.id, name: name.data, color: color.data,
  });
  revalidatePath("/app/personal/organize");
}

export async function organizePersonalDocumentAction(formData: FormData): Promise<void> {
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  const folderValue = z.union([z.literal(""), z.string().uuid()]).safeParse(formData.get("folderId"));
  const tagIds = z.array(z.string().uuid()).max(20).safeParse(formData.getAll("tagIds"));
  if (!documentId.success || !folderValue.success || !tagIds.success) return;
  const session = await createSupabaseServerClient();
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return;
  const { error } = await session.rpc("organize_personal_document", {
    p_document_id: documentId.data,
    p_folder_id: folderValue.data || null,
    p_tag_ids: [...new Set(tagIds.data)],
  });
  if (error) return;
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/organize");
  revalidatePath(`/app/personal/${documentId.data}`);
}


export type PersonalSavedViewActionState = { error?: string; success?: string };
const personalSavedViewSchema = z.object({
  name: z.string().trim().min(1).max(48),
  mode: z.enum(["active","archived"]),
  query: z.string().max(120),
  category: z.enum(["all","identity","education","employment","finance","health_admin","housing","legal","certificate","other"]),
  expiry: z.enum(["all","expiring","expired","no-date"]),
  sort: z.enum(["recent","oldest","title"]),
});

export async function savePersonalDocumentViewAction(
  _previous: PersonalSavedViewActionState,
  formData: FormData,
): Promise<PersonalSavedViewActionState> {
  const parsed = personalSavedViewSchema.safeParse({
    name: formData.get("name"),
    mode: formData.get("mode"),
    query: formData.get("query") ?? "",
    category: formData.get("category") ?? "all",
    expiry: formData.get("expiry") ?? "all",
    sort: formData.get("sort") ?? "recent",
  });
  if (!parsed.success) return { error: "Vérifiez le nom et les filtres de cette vue." };
  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le service des vues enregistrées est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous pour enregistrer cette vue." };
  const { count, error: countError } = await session.from("personal_document_saved_views")
    .select("id", { count: "exact", head: true })
    .eq("owner_user_id", auth.user.id).eq("document_mode", parsed.data.mode);
  if (countError) return { error: "Impossible de vérifier le nombre de vues enregistrées." };
  if ((count ?? 0) >= 20) return { error: "Cette liste contient déjà 20 vues enregistrées. Supprimez-en une avant d'en créer une autre." };
  const { error } = await session.from("personal_document_saved_views").insert({
    owner_user_id: auth.user.id,
    name: parsed.data.name,
    document_mode: parsed.data.mode,
    filters: {
      query: parsed.data.query,
      category: parsed.data.category,
      expiry: parsed.data.expiry,
      sort: parsed.data.sort,
    },
  });
  if (error) {
    return { error: error.code === "23505"
      ? "Une vue porte déjà ce nom dans cette liste."
      : "La vue n'a pas pu être enregistrée." };
  }
  revalidatePath("/app/personal");
  return { success: "Vue enregistrée. Vous pourrez la réappliquer en un clic." };
}

export async function deletePersonalDocumentViewAction(formData: FormData): Promise<void> {
  const id = z.string().uuid().safeParse(formData.get("viewId"));
  if (!id.success) return;
  let session;
  try { session = await createSupabaseServerClient(); } catch { return; }
  const { data: auth } = await session.auth.getUser();
  if (!auth.user) return;
  await session.from("personal_document_saved_views").delete()
    .eq("id", id.data).eq("owner_user_id", auth.user.id);
  revalidatePath("/app/personal");
}

export type PersonalBulkLifecycleState = { error?: string; success?: string };
export async function bulkUpdatePersonalDocumentLifecycleAction(
  _previous: PersonalBulkLifecycleState,
  formData: FormData,
): Promise<PersonalBulkLifecycleState> {
  const intent = z.enum(["archive","restore"]).safeParse(formData.get("intent"));
  const ids = z.array(z.string().uuid()).min(1).max(100).safeParse(formData.getAll("documentIds"));
  if (!intent.success || !ids.success) {
    return { error: "Sélectionnez entre 1 et 100 documents valides." };
  }
  const uniqueIds = [...new Set(ids.data)];
  if (uniqueIds.length !== ids.data.length) return { error: "La sélection contient des doublons." };
  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous avant cette opération." };
  const { data, error } = await session.rpc("bulk_update_personal_document_lifecycle", {
    p_document_ids: uniqueIds,
    p_intent: intent.data,
  });
  if (error || data !== uniqueIds.length) {
    return { error: "Aucun changement n'a été effectué : au moins un document est indisponible ou son état a changé." };
  }
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/trash");
  return { success: intent.data === "archive"
    ? uniqueIds.length + " document(s) archivé(s) atomiquement."
    : uniqueIds.length + " document(s) restauré(s) atomiquement." };
}


export type PersonalBulkOrganizationState = { error?: string; success?: string };

const personalOrganizationItemSchema = z.object({
  itemType: z.enum(["folder","tag"]),
  intent: z.enum(["rename","delete"]),
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(64).optional(),
  color: personalOrganizationColorSchema.optional(),
});

export async function managePersonalOrganizationItemAction(formData: FormData): Promise<void> {
  const parsed = personalOrganizationItemSchema.safeParse({
    itemType: formData.get("itemType"),
    intent: formData.get("intent"),
    id: formData.get("id"),
    name: formData.get("name") || undefined,
    color: formData.get("color") || undefined,
  });
  if (!parsed.success) return;
  if (parsed.data.intent === "rename" && (!parsed.data.name || !parsed.data.color)) return;
  if (parsed.data.itemType === "tag" && parsed.data.name && parsed.data.name.length > 32) return;

  let session;
  try { session = await createSupabaseServerClient(); } catch { return; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return;
  if (parsed.data.itemType === "folder") {
    if (parsed.data.intent === "delete") {
      await session.from("personal_document_folders").delete()
        .eq("id", parsed.data.id).eq("owner_user_id", auth.user.id);
    } else {
      await session.from("personal_document_folders").update({ name: parsed.data.name, color: parsed.data.color })
        .eq("id", parsed.data.id).eq("owner_user_id", auth.user.id);
    }
  } else if (parsed.data.intent === "delete") {
    await session.from("personal_document_tags").delete()
      .eq("id", parsed.data.id).eq("owner_user_id", auth.user.id);
  } else {
    await session.from("personal_document_tags").update({ name: parsed.data.name, color: parsed.data.color })
      .eq("id", parsed.data.id).eq("owner_user_id", auth.user.id);
  }
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/organize");
}

export async function bulkOrganizePersonalDocumentsAction(
  _previous: PersonalBulkOrganizationState,
  formData: FormData,
): Promise<PersonalBulkOrganizationState> {
  const ids = z.array(z.string().uuid()).min(1).max(100).safeParse(formData.getAll("documentIds"));
  const folder = z.union([z.literal(""), z.string().uuid()]).safeParse(formData.get("folderId"));
  const tags = z.array(z.string().uuid()).max(20).safeParse(formData.getAll("tagIds"));
  const replaceTags = formData.get("replaceTags") === "true";
  if (!ids.success || !folder.success || !tags.success) {
    return { error: "Sélectionnez de 1 à 100 documents, un dossier valide et au plus 20 étiquettes." };
  }
  const uniqueIds = [...new Set(ids.data)];
  const uniqueTags = [...new Set(tags.data)];
  if (uniqueIds.length !== ids.data.length || uniqueTags.length !== tags.data.length) {
    return { error: "La sélection contient des identifiants en double." };
  }
  let session;
  try { session = await createSupabaseServerClient(); }
  catch { return { error: "Le service documentaire est indisponible." }; }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous avant cette opération." };
  const { data, error } = await session.rpc("bulk_organize_personal_documents", {
    p_document_ids: uniqueIds,
    p_folder_id: folder.data || null,
    p_tag_ids: uniqueTags,
    p_replace_tags: replaceTags,
  });
  if (error || data !== uniqueIds.length) {
    return { error: "Aucun classement n'a été modifié : un document, dossier ou une étiquette est indisponible." };
  }
  revalidatePath("/app/personal");
  revalidatePath("/app/personal/organize");
  return { success: uniqueIds.length + " document(s) reclassé(s) atomiquement." };
}
