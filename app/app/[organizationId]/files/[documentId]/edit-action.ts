"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { documentTitleSchema, documentTypeSchema } from "../../../../../lib/document";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";

export type EditDocumentState = { error?: string; success?: string };

export async function editDocumentAction(_previous: EditDocumentState, form: FormData): Promise<EditDocumentState> {
  const parsed = z.object({
    organizationId: z.string().uuid(), documentId: z.string().uuid(),
    title: documentTitleSchema, documentType: documentTypeSchema,
    description: z.string().trim().max(2000),
  }).safeParse({ organizationId: form.get("organizationId"), documentId: form.get("documentId"), title: form.get("title"), documentType: form.get("documentType"), description: form.get("description") });
  if (!parsed.success) return { error: "Vérifiez le titre, le type et la description (2 000 caractères maximum)." };
  const { organizationId, documentId, title, documentType, description } = parsed.data;
  try {
    const supabase = await createSupabaseServerClient();
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

    // RLS enforces active editor membership and creator/manager authority at update time.
    const { data, error } = await supabase.from("documents")
      .update({ title, document_type: documentType, description: description || null })
      .eq("organization_id", organizationId).eq("id", documentId)
      .eq("status", "active").is("archived_at", null).select("id").maybeSingle();
    if (error || !data) return { error: "Modification impossible. Vérifiez vos droits et que le document est actif." };
    revalidatePath(`/app/${organizationId}/files`);
    revalidatePath(`/app/${organizationId}/files/${documentId}`);
    return { success: "Informations enregistrées." };
  } catch {
    return { error: "Modification indisponible. Réessayez plus tard." };
  }
}
