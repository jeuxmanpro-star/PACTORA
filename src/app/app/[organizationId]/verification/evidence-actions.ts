"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface InstitutionalEvidenceState { error?: string; success?: string; }

const inputSchema = z.object({
  organizationId: z.string().uuid(),
  category: z.enum(["registration_certificate","tax_registration","proof_of_address","director_identity","beneficial_ownership","board_mandate","operating_license","other"]),
  title: z.string().trim().min(2).max(180),
  documentId: z.string().uuid().optional(),
});

function fileType(bytes: Uint8Array, declared: string): boolean {
  if (declared === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0,5)) === "%PDF-";
  if (declared === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (declared === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  if (declared === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  return false;
}

export async function uploadInstitutionalEvidenceAction(
  _previous: InstitutionalEvidenceState,
  formData: FormData,
): Promise<InstitutionalEvidenceState> {
  const parsed = inputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    category: formData.get("category"),
    title: formData.get("title"),
    documentId: formData.get("documentId") || undefined,
  });
  const file = formData.get("file");
  if (!parsed.success || !(file instanceof File)) return { error: "Renseignez le type, le titre et une pièce justificative." };
  if (file.size < 1 || file.size > 15 * 1024 * 1024) return { error: "La pièce doit peser au maximum 15 Mio." };
  if (!["application/pdf","image/jpeg","image/png","image/webp"].includes(file.type)) {
    return { error: "Formats acceptés : PDF, JPEG, PNG ou WebP." };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!fileType(bytes,file.type)) return { error: "Le contenu réel ne correspond pas au format annoncé." };
  const filename = file.name.replace(/[\\/\u0000-\u001f]/g,"_").slice(0,180) || "evidence";
  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id",parsed.data.organizationId)
    .eq("user_id",auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role)) {
    return { error: "Seuls le propriétaire et les administrateurs peuvent déposer les pièces institutionnelles." };
  }

  let documentId = parsed.data.documentId;
  let versionNumber = 1;
  if (documentId) {
    const { data: existing } = await supabase.from("organization_verification_documents")
      .select("id,latest_version_number,status").eq("id",documentId)
      .eq("organization_id",parsed.data.organizationId).maybeSingle();
    if (!existing || !["replacement_requested","rejected","expired","uploaded"].includes(existing.status)) {
      return { error: "Ce dossier ne peut pas recevoir une nouvelle version actuellement." };
    }
    versionNumber = existing.latest_version_number + 1;
  } else {
    documentId = crypto.randomUUID();
  }
  const versionId = crypto.randomUUID();
  const storagePath = parsed.data.organizationId + "/" + documentId + "/" + versionId + "/evidence";
  const { error: uploadError } = await supabase.storage.from("pactora-institutional-evidence")
    .upload(storagePath,file,{contentType:file.type,upsert:false});
  if (uploadError) return { error: "Le dépôt privé a échoué. Vérifiez que le coffre de pièces institutionnelles est activé." };

  if (!parsed.data.documentId) {
    const { error } = await supabase.from("organization_verification_documents").insert({
      id:documentId,organization_id:parsed.data.organizationId,category:parsed.data.category,
      title:parsed.data.title,status:"uploaded",created_by:auth.user.id,
    });
    if (error) return { error: "Le fichier a été téléversé mais son dossier n'a pas pu être enregistré. L'objet reste inaccessible sans version enregistrée." };
  }
  const { error: versionError } = await supabase.from("organization_verification_document_versions").insert({
    id:versionId,document_id:documentId,organization_id:parsed.data.organizationId,
    version_number:versionNumber,storage_path:storagePath,original_filename:filename,
    mime_type:file.type,byte_size:file.size,checksum_sha256:createHash("sha256").update(bytes).digest("hex"),
    uploaded_by:auth.user.id,
  });
  if (versionError) return { error: "La version n'a pas pu être enregistrée. Le fichier demeure inaccessible sans enregistrement valide." };
  revalidatePath("/app/"+parsed.data.organizationId+"/verification");
  return { success: versionNumber === 1 ? "Pièce déposée dans le coffre institutionnel privé." : "Nouvelle version déposée. Elle doit être examinée avant toute validation." };
}
