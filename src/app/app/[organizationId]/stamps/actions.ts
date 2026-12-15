"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StampActionState = { error?: string; success?: string };

const allowed = new Set(["image/png", "image/jpeg", "image/webp"]);
const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

async function authorize(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Votre session a expiré." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Vous n’avez pas l’autorisation de gérer les cachets de cette organisation." as const };
  }
  return { supabase, userId: auth.user.id };
}

export async function saveStampAssetAction(formData: FormData): Promise<StampActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const file = formData.get("file");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return { error: "Organisation invalide." };
  if (!name || name.length > 120) return { error: "Donnez un nom de 1 à 120 caractères au cachet." };
  if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024 || !allowed.has(file.type)) {
    return { error: "Fichier invalide. PNG, JPEG ou WebP de 5 Mo maximum requis." };
  }
  const access = await authorize(organizationId);
  if ("error" in access) return { error: access.error };
  const id = crypto.randomUUID();
  const path = `${organizationId}/${id}/stamp.${extensions[file.type]}`;
  const { error: uploadError } = await access.supabase.storage.from("pactora-private-stamps")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return { error: "Le cachet n’a pas pu être envoyé dans la bibliothèque privée." };
  const { error: insertError } = await access.supabase.from("stamp_assets").insert({
    id, organization_id: organizationId, name, storage_path: path,
    mime_type: file.type, byte_size: file.size, created_by: access.userId,
  });
  if (insertError) {
    await access.supabase.storage.from("pactora-private-stamps").remove([path]);
    return { error: "Le fichier a été transféré mais son enregistrement a échoué. Réessayez." };
  }
  revalidatePath(`/app/${organizationId}/stamps`);
  return { success: "Cachet enregistré dans la bibliothèque privée de l’organisation." };
}

export async function archiveStampAssetAction(formData: FormData): Promise<StampActionState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const stampId = String(formData.get("stampId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(stampId)) {
    return { error: "Référence de cachet invalide." };
  }
  const access = await authorize(organizationId);
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.from("stamp_assets")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", stampId).eq("organization_id", organizationId).is("archived_at", null)
    .select("id").maybeSingle();
  if (error || !data) return { error: "Ce cachet est introuvable, déjà archivé ou inaccessible." };
  revalidatePath(`/app/${organizationId}/stamps`);
  return { success: "Cachet archivé. Le fichier est conservé pour audit." };
}
