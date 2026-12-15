"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  MAX_SIGNATURE_ASSET_BYTES,
  buildSignatureAssetStoragePath,
  inspectSignaturePng,
  signatureAssetLabelSchema,
  signatureAssetTypeSchema,
} from "@/lib/signature-assets";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface SignatureAssetActionState { error?: string; success?: string; }

const organizationIdSchema = z.string().uuid();

async function getAssetManager(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." } as const;
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seuls les responsables actifs peuvent gérer la bibliothèque de signatures." } as const;
  }
  return { supabase, userId: auth.user.id } as const;
}

export async function uploadSignatureAssetAction(
  _previous: SignatureAssetActionState,
  formData: FormData,
): Promise<SignatureAssetActionState> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  const label = signatureAssetLabelSchema.safeParse(formData.get("label"));
  const assetType = signatureAssetTypeSchema.safeParse(formData.get("assetType"));
  const file = formData.get("file");
  if (!organizationId.success || !label.success || !assetType.success || !(file instanceof File)) {
    return { error: "Renseignez un nom, un type et sélectionnez une image PNG." };
  }
  if (file.type !== "image/png" || file.size < 24 || file.size > MAX_SIGNATURE_ASSET_BYTES) {
    return { error: "Format refusé. Importez un PNG de 8 Mio maximum." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const dimensions = inspectSignaturePng(bytes);
  if (!dimensions) return { error: "Image PNG invalide ou dimensions supérieures à 4 000 × 4 000 pixels." };

  const access = await getAssetManager(organizationId.data);
  if ("error" in access) return { error: access.error };
  const { supabase, userId } = access;
  const assetId = randomUUID();
  const storagePath = buildSignatureAssetStoragePath({ organizationId: organizationId.data, assetId });
  const checksum = createHash("sha256").update(bytes).digest("hex");

  const { error: rowError } = await supabase.from("signature_assets").insert({
    id: assetId,
    organization_id: organizationId.data,
    created_by: userId,
    asset_type: assetType.data,
    label: label.data,
    storage_path: storagePath,
    mime_type: "image/png",
    byte_size: bytes.byteLength,
    checksum_sha256: checksum,
    image_width: dimensions.width,
    image_height: dimensions.height,
    status: "upload_pending",
  });
  if (rowError) return { error: "Impossible de réserver cet actif. Vérifiez les droits et appliquez la migration Pactora Sign." };

  const { error: uploadError } = await supabase.storage
    .from("pactora-signature-assets")
    .upload(storagePath, bytes, { contentType: "image/png", cacheControl: "3600", upsert: false });

  if (uploadError) {
    await supabase.from("signature_assets").update({ status: "failed" }).eq("id", assetId).eq("organization_id", organizationId.data);
    return { error: "Le fichier n'a pas pu être stocké dans le coffre privé. L'entrée a été marquée comme échouée." };
  }

  const { error: readyError } = await supabase.from("signature_assets")
    .update({ status: "ready" })
    .eq("id", assetId)
    .eq("organization_id", organizationId.data)
    .eq("status", "upload_pending");

  if (readyError) {
    return { error: "Le fichier est stocké, mais son activation a échoué. Il reste inaccessible dans la bibliothèque jusqu'à réconciliation." };
  }

  revalidatePath(`/app/${organizationId.data}/signatures`);
  return { success: "Actif enregistré dans la bibliothèque privée de cette organisation." };
}

export async function archiveSignatureAssetAction(formData: FormData): Promise<void> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  const assetId = z.string().uuid().safeParse(formData.get("assetId"));
  if (!organizationId.success || !assetId.success) return;
  const access = await getAssetManager(organizationId.data);
  if ("error" in access) return;

  await access.supabase.from("signature_assets")
    .update({ status: "archived", archived_at: new Date().toISOString() })
    .eq("id", assetId.data)
    .eq("organization_id", organizationId.data)
    .eq("status", "ready");
  revalidatePath(`/app/${organizationId.data}/signatures`);
}
