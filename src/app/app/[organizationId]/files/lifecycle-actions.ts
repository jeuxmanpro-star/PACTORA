"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface DocumentLifecycleState { error?: string; success?: string; }

const lifecycleInput = z.object({
  organizationId: z.string().uuid(),
  documentId: z.string().uuid(),
});

async function changeDocumentLifecycle(formData: FormData, nextStatus: "active" | "archived"): Promise<DocumentLifecycleState> {
  const parsed = lifecycleInput.safeParse({
    organizationId: formData.get("organizationId"),
    documentId: formData.get("documentId"),
  });
  if (!parsed.success) return { error: "Document invalide." };

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Session expirée. Reconnectez-vous." };

  const { data: document, error: lookupError } = await supabase
    .from("documents")
    .select("id, created_by, status")
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .maybeSingle();

  if (lookupError || !document) return { error: "Document introuvable ou accès refusé." };
  if (document.status === nextStatus) {
    return { error: nextStatus === "archived" ? "Ce document est déjà archivé." : "Ce document est déjà actif." };
  }

  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, status")
    .eq("organization_id", parsed.data.organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();

  const canManage = membership?.status === "active"
    && ["owner", "admin", "manager"].includes(membership.role);
  if (!canManage && document.created_by !== auth.user.id) {
    return { error: "Seul le créateur du document ou un responsable de l’organisation peut effectuer cette action." };
  }

  const update = nextStatus === "archived"
    ? { status: "archived", archived_at: new Date().toISOString() }
    : { status: "active", archived_at: null };

  const { data: changed, error } = await supabase
    .from("documents")
    .update(update)
    .eq("id", parsed.data.documentId)
    .eq("organization_id", parsed.data.organizationId)
    .eq("status", document.status)
    .select("id")
    .maybeSingle();

  if (error || !changed) {
    return { error: "Le cycle de vie du document a changé entre-temps ou vos droits ne permettent pas cette opération." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/files`);
  revalidatePath(`/app/${parsed.data.organizationId}/files/${parsed.data.documentId}`);
  return {
    success: nextStatus === "archived"
      ? "Document archivé. Ses versions sont conservées et ne sont plus téléchargeables."
      : "Document restauré. Ses versions d’origine sont de nouveau accessibles aux membres autorisés.",
  };
}

export async function archiveDocumentAction(_previous: DocumentLifecycleState, formData: FormData) {
  return changeDocumentLifecycle(formData, "archived");
}

export async function restoreDocumentAction(_previous: DocumentLifecycleState, formData: FormData) {
  return changeDocumentLifecycle(formData, "active");
}
