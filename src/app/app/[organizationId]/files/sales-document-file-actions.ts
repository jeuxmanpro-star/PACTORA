"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface SalesDocumentFileLinkState { error?: string; success?: string; }

const schema = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
  salesDocumentId: z.string().uuid(),
  relationType: z.enum(["supporting", "signed_copy", "delivery_proof", "customer_attachment", "other"]),
  label: z.string().trim().min(2).max(160),
});

export async function linkPrivateFileToSalesDocumentAction(
  _previous: SalesDocumentFileLinkState,
  formData: FormData,
): Promise<SalesDocumentFileLinkState> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
    salesDocumentId: formData.get("salesDocumentId"),
    relationType: formData.get("relationType"),
    label: formData.get("label"),
  });
  if (!parsed.success) return { error: "Vérifiez le document commercial, le type de lien et le libellé." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Seul un responsable actif peut rattacher un fichier à un document commercial." };
  }

  const { error } = await supabase.rpc("link_private_file_to_sales_document", {
    target_organization_id: parsed.data.organizationId,
    target_sales_document_id: parsed.data.salesDocumentId,
    target_document_id: parsed.data.documentId,
    target_relation_type: parsed.data.relationType,
    target_label: parsed.data.label,
  });
  if (error) {
    if (error.code === "42501") return { error: "Votre rôle ne permet pas cette opération." };
    if (error.code === "23503") return { error: "Le fichier doit être actif, appartenir à cette organisation et posséder une version enregistrée." };
    if (error.code === "22023") return { error: "Les informations du lien sont invalides." };
    return { error: "Le rattachement n'a pas pu être enregistré." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  revalidatePath(`/app/${parsed.data.organizationId}/documents/${parsed.data.salesDocumentId}`);
  return { success: "Fichier rattaché au document commercial." };
}
