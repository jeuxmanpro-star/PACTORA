"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { applyStampsToPdf, StampPdfError } from "@/lib/stamp-pdf";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StampActionState = { error?: string; success?: string };

const allowed = new Set(["image/png", "image/jpeg", "image/webp"]);
const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

function validImageSignature(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === "image/png") {
    return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  }
  if (mimeType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mimeType === "image/webp") {
    return bytes.length >= 12
      && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
      && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  return false;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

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
  const fileBytes = new Uint8Array(await file.arrayBuffer());
  if (!validImageSignature(fileBytes, file.type)) {
    return { error: "Le contenu réel du fichier ne correspond pas à son format déclaré." };
  }
  const checksumSha256 = sha256(fileBytes);
  const access = await authorize(organizationId);
  if ("error" in access) return { error: access.error };
  const { count, error: countError } = await access.supabase.from("stamp_assets")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId).is("archived_at", null);
  if (countError) return { error: "Impossible de vérifier la capacité de la bibliothèque." };
  if ((count ?? 0) >= 50) return { error: "La bibliothèque est limitée à 50 cachets actifs. Archivez un ancien cachet pour libérer une place." };
  const id = randomUUID();
  const path = `${organizationId}/${id}/stamp.${extensions[file.type]}`;
  const { error: uploadError } = await access.supabase.storage.from("pactora-private-stamps")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return { error: "Le cachet n’a pas pu être envoyé dans la bibliothèque privée." };
  const { error: insertError } = await access.supabase.from("stamp_assets").insert({
    id, organization_id: organizationId, name, storage_path: path,
    mime_type: file.type, byte_size: file.size, checksum_sha256: checksumSha256, created_by: access.userId,
  });
  if (insertError) {
    await access.supabase.storage.from("pactora-private-stamps").remove([path]);
    if (insertError.code === "23514") return { error: "La bibliothèque est limitée à 50 cachets actifs. Archivez un ancien cachet pour libérer une place." };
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


export async function createPdfPreviewUrlAction(
  organizationId: string,
  documentId: string,
  versionId: string,
): Promise<{ url?: string; error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)
    || !/^[0-9a-f-]{36}$/i.test(documentId)
    || !/^[0-9a-f-]{36}$/i.test(versionId)) {
    return { error: "Référence de document invalide." };
  }
  const access = await authorize(organizationId);
  if ("error" in access) return { error: access.error };
  const [{ data: document }, { data: version }] = await Promise.all([
    access.supabase.from("documents").select("id,status,archived_at")
      .eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    access.supabase.from("document_versions")
      .select("id,storage_path,mime_type,byte_size,checksum_sha256")
      .eq("id", versionId).eq("document_id", documentId)
      .eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (!document || document.status !== "active" || document.archived_at) {
    return { error: "Ce document n’est plus disponible." };
  }
  if (!version || version.mime_type !== "application/pdf"
    || !version.checksum_sha256 || !/^[a-f0-9]{64}$/.test(version.checksum_sha256)
    || version.byte_size > 50 * 1024 * 1024) {
    return { error: "Cette version PDF ne peut pas être prévisualisée." };
  }
  const { data, error } = await access.supabase.storage
    .from("pactora-private-documents").createSignedUrl(version.storage_path, 300);
  if (error || !data?.signedUrl) return { error: "Impossible de préparer l’aperçu privé du PDF." };
  return { url: data.signedUrl };
}

export interface ApplyStampToPdfState {
  error?: string;
  success?: string;
  documentId?: string;
  versionNumber?: number;
}

const stampPlacementSchema = z.object({
  stampId: z.string().uuid(),
  pageNumber: z.number().int().min(1).max(1000),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
  rotation: z.number().int().min(0).max(359).default(0),
}).superRefine((value, context) => {
  if (value.x + value.width > 1 || value.y + value.height > 1) {
    context.addIssue({ code: "custom", path: ["width"], message: "Chaque cachet doit rester entièrement dans sa page." });
  }
});

const applyStampSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentVersionId: z.string().uuid(),
  placements: z.array(stampPlacementSchema).min(1).max(30),
});

export async function applyStampToPdfAction(
  _previous: ApplyStampToPdfState,
  formData: FormData,
): Promise<ApplyStampToPdfState> {
  const [documentId, documentVersionId] = String(formData.get("documentVersion") ?? "").split(":");
  let rawPlacements: unknown;
  try {
    rawPlacements = JSON.parse(String(formData.get("placements") ?? "[]"));
  } catch {
    return { error: "La liste des cachets est invalide. Vérifiez les placements puis réessayez." };
  }
  const parsed = applyStampSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId,
    documentVersionId,
    placements: rawPlacements,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Paramètres de placement invalides." };

  const input = parsed.data;
  const access = await authorize(input.organizationId);
  if ("error" in access) return { error: access.error };

  const [{ data: document }, { data: version }] = await Promise.all([
    access.supabase.from("documents")
      .select("id,title,status,archived_at")
      .eq("id", input.documentId).eq("organization_id", input.organizationId).maybeSingle(),
    access.supabase.from("document_versions")
      .select("id,version_number,storage_path,original_filename,mime_type,checksum_sha256")
      .eq("id", input.documentVersionId).eq("document_id", input.documentId)
      .eq("organization_id", input.organizationId).maybeSingle(),
  ]);

  if (!document || document.status !== "active" || document.archived_at) {
    return { error: "Le document est introuvable, archivé ou inactif." };
  }
  const expectedChecksum = version?.checksum_sha256;
  if (!version || version.mime_type !== "application/pdf" || !expectedChecksum || !/^[a-f0-9]{64}$/.test(expectedChecksum)) {
    return { error: "La version choisie doit être un PDF privé avec une empreinte SHA-256 vérifiable." };
  }

  const stampIds = [...new Set(input.placements.map((placement) => placement.stampId))];
  const { data: stampRows, error: stampQueryError } = await access.supabase.from("stamp_assets")
    .select("id,name,storage_path,mime_type,checksum_sha256")
    .in("id", stampIds).eq("organization_id", input.organizationId)
    .is("archived_at", null);
  if (stampQueryError || !stampRows || stampRows.length !== stampIds.length
    || stampRows.some((stamp) => stamp.mime_type !== "image/png")) {
    return { error: "Un ou plusieurs cachets sont indisponibles. Seuls les cachets PNG actifs de cette organisation sont acceptés." };
  }
  const stampById = new Map<string, (typeof stampRows)[number]>();
  stampRows.forEach((stamp) => stampById.set(stamp.id, stamp));

  const { data: latestVersion } = await access.supabase.from("document_versions")
    .select("id,version_number").eq("document_id", input.documentId)
    .eq("organization_id", input.organizationId)
    .order("version_number", { ascending: false }).limit(1).maybeSingle();
  if (!latestVersion || latestVersion.id !== version.id) {
    return { error: "Cette version n’est plus la plus récente. Actualisez la page avant d’appliquer les cachets." };
  }
  const versionNumber = latestVersion.version_number + 1;

  const { data: sourceBlob, error: sourceError } = await access.supabase.storage
    .from("pactora-private-documents").download(version.storage_path);
  if (sourceError || !sourceBlob) return { error: "Le PDF source n’est plus accessible dans le coffre privé." };
  const sourcePdf = new Uint8Array(await sourceBlob.arrayBuffer());
  if (sourcePdf.byteLength > 50 * 1024 * 1024) return { error: "Le PDF source dépasse la limite de traitement autorisée." };

  const stampBytesById = new Map<string, Uint8Array>();
  const stampChecksumById = new Map<string, string>();
  for (const stampId of stampIds) {
    const stamp = stampById.get(stampId);
    if (!stamp) return { error: "Un cachet sélectionné n’est plus disponible." };
    const { data, error } = await access.supabase.storage.from("pactora-private-stamps").download(stamp.storage_path);
    if (error || !data) return { error: `Le cachet « ${stamp.name} » n’est plus accessible dans la bibliothèque privée.` };
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (bytes.byteLength > 5 * 1024 * 1024) return { error: "Un cachet dépasse la limite de traitement autorisée." };
    if (!validImageSignature(bytes, "image/png")) return { error: "Un cachet PNG enregistré contient des données invalides." };
    const checksum = sha256(bytes);
    if (stamp.checksum_sha256 && stamp.checksum_sha256 !== checksum) {
      return { error: "Le cachet « " + stamp.name + " » ne correspond plus à son empreinte enregistrée." };
    }
    stampBytesById.set(stampId, bytes);
    stampChecksumById.set(stampId, checksum);
  }

  let rendered: Awaited<ReturnType<typeof applyStampsToPdf>>;
  try {
    rendered = await applyStampsToPdf({
      sourcePdf,
      expectedSourceSha256: expectedChecksum,
      placements: input.placements.map((placement) => ({
        ...placement,
        stampPng: stampBytesById.get(placement.stampId)!,
      })),
    });
  } catch (error) {
    if (error instanceof StampPdfError) return { error: error.message };
    return { error: "Le PDF n’a pas pu être traité. La version source reste intacte." };
  }

  if (rendered.pdfBytes.byteLength > 50 * 1024 * 1024) {
    return { error: "Le PDF final dépasse la limite de stockage de 50 Mo." };
  }

  const newVersionId = randomUUID();
  const safeBase = version.original_filename.replace(/\.pdf$/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 180) || "document";
  const filename = `${safeBase}-cachets-v${versionNumber}.pdf`;
  const storagePath = `${input.organizationId}/${input.documentId}/${newVersionId}/${filename}`;

  const { error: uploadError } = await access.supabase.storage.from("pactora-private-documents")
    .upload(storagePath, Buffer.from(rendered.pdfBytes), { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: "Le nouveau PDF n’a pas pu être enregistré. Le document source n’a pas été modifié." };

  const placementEvidence = input.placements.map((placement) => {
    const stamp = stampById.get(placement.stampId)!;
    return {
      stamp_id: placement.stampId,
      stamp_name: stamp.name,
      stamp_sha256: stampChecksumById.get(placement.stampId)!,
      page_number: placement.pageNumber,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      rotation: placement.rotation,
    };
  });
  const { data: registration, error: registrationError } = await access.supabase.rpc("register_stamp_application", {
    target_organization_id: input.organizationId,
    target_document_id: input.documentId,
    target_source_version_id: version.id,
    target_output_version_id: newVersionId,
    target_storage_path: storagePath,
    target_filename: filename,
    target_byte_size: rendered.pdfBytes.byteLength,
    target_output_checksum_sha256: rendered.finalPdfSha256,
    target_placements: placementEvidence,
  });
  if (registrationError || !registration?.[0]) {
    await access.supabase.storage.from("pactora-private-documents").remove([storagePath]);
    if (registrationError?.code === "40001") return { error: "Le document a changé pendant le traitement. Actualisez la page puis réessayez." };
    return { error: "Le PDF a été préparé mais son enregistrement sécurisé de preuve a échoué. La source reste intacte." };
  }
  const registeredVersionNumber = registration[0].version_number as number;

  revalidatePath(`/app/${input.organizationId}/stamps`);
  revalidatePath(`/app/${input.organizationId}/files/${input.documentId}`);
  return {
    success: `${input.placements.length} cachet(s) appliqué(s). Une nouvelle version PDF v${registeredVersionNumber} a été créée avec sa preuve de placement immuable ; la source reste conservée.`,
    documentId: input.documentId,
    versionNumber: registeredVersionNumber,
  };
}
