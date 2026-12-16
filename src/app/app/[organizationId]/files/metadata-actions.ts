"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { documentFolderSchema, documentReferenceSchema, parseDocumentTags } from "@/lib/document-metadata";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DocumentMetadataState { error?: string; success?: string; }

const inputSchema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  folderName: documentFolderSchema,
  referenceCode: documentReferenceSchema,
  tags: z.array(z.string().trim().min(1).max(32)).max(12),
});

export async function updateDocumentMetadataAction(
  _previous: DocumentMetadataState,
  formData: FormData,
): Promise<DocumentMetadataState> {
  let tags: string[];
  try {
    tags = parseDocumentTags(String(formData.get("tags") ?? ""));
  } catch {
    return { error: "Les étiquettes doivent être limitées à 12 éléments de 32 caractères maximum." };
  }

  const parsed = inputSchema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    folderName: String(formData.get("folderName") ?? ""),
    referenceCode: String(formData.get("referenceCode") ?? ""),
    tags,
  });
  if (!parsed.success) return { error: "Les informations de classement sont invalides." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: document, error: lookupError } = await supabase
    .from("documents")
    .select("id, created_by")
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .maybeSingle();
  if (lookupError || !document) return { error: "Document introuvable ou accès refusé." };

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  const manager = membership?.status === "active"
    && ["owner", "admin", "manager"].includes(membership.role);
  if (!manager && document.created_by !== auth.user.id) {
    return { error: "Seul le créateur ou un responsable peut modifier le classement." };
  }

  const { error } = await supabase
    .from("documents")
    .update({
      folder_name: parsed.data.folderName,
      reference_code: parsed.data.referenceCode,
      tags: parsed.data.tags,
    })
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId);

  if (error) return { error: "Impossible d’enregistrer le classement. Vérifiez les droits et la migration." };

  revalidatePath(`/app/${parsed.data.organizationId}/files`);
  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  return { success: "Classement documentaire enregistré." };
}
