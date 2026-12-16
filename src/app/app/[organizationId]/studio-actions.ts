"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { documentTemplateSchema } from "@/lib/document-design";
import { visualizationConfigSchema } from "@/lib/visualization";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const organizationIdSchema = z.string().uuid();
const viewSourceSchema = z.enum(["documents_monthly", "invoice_amounts_monthly", "payments_monthly", "documents_by_type", "documents_by_status"]);

export type StudioActionState = { success?: string; error?: string; id?: string };

async function requireStudioManager(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Session expirée. Reconnectez-vous." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "La gestion du studio est réservée aux responsables de l’organisation." as const };
  }
  return { supabase, userId: auth.user.id };
}

export async function saveDocumentTemplateAction(formData: FormData): Promise<StudioActionState> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  if (!organizationId.success) return { error: "Organisation invalide." };
  const raw = formData.get("template");
  if (typeof raw !== "string" || raw.length > 65536) return { error: "Configuration de modèle invalide ou trop volumineuse." };
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return { error: "Le modèle ne contient pas un JSON valide." }; }
  const parsed = documentTemplateSchema.safeParse(input);
  if (!parsed.success) return { error: "Certains paramètres du modèle sont invalides. Vérifiez les couleurs, les marges, les blocs et les textes." };
  const access = await requireStudioManager(organizationId.data);
  if ("error" in access) return { error: access.error };
  const template = parsed.data;
  const { data, error } = await access.supabase.rpc("save_organization_document_template", {
    target_organization_id: organizationId.data,
    target_template_id: template.id ?? null,
    template_type: template.documentType,
    template_name: template.name,
    template_style: template.styleId,
    template_config: template,
    make_default: template.isDefault,
  });
  if (error || !data) return { error: "Enregistrement impossible. Vérifiez le modèle et réessayez." };
  revalidatePath(`/app/${organizationId.data}/document-studio`);
  return { success: "Modèle enregistré et versionné.", id: String(data) };
}

export async function archiveDocumentTemplateAction(formData: FormData): Promise<StudioActionState> {
  const parsed = z.object({ organizationId: organizationIdSchema, templateId: z.string().uuid() }).safeParse({
    organizationId: formData.get("organizationId"), templateId: formData.get("templateId"),
  });
  if (!parsed.success) return { error: "Modèle invalide." };
  const access = await requireStudioManager(parsed.data.organizationId);
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.from("organization_document_templates")
    .update({ archived_at: new Date().toISOString(), is_default: false, updated_by: access.userId })
    .eq("id", parsed.data.templateId).eq("organization_id", parsed.data.organizationId).is("archived_at", null)
    .select("id").maybeSingle();
  if (error || !data) return { error: "Archivage impossible ou modèle déjà archivé." };
  revalidatePath(`/app/${parsed.data.organizationId}/document-studio`);
  return { success: "Modèle archivé. Les documents déjà émis restent inchangés." };
}

export async function saveVisualizationViewAction(formData: FormData): Promise<StudioActionState> {
  const parsed = z.object({
    organizationId: organizationIdSchema,
    viewId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(80),
    dataSource: viewSourceSchema,
    config: z.string().max(32768),
  }).safeParse({
    organizationId: formData.get("organizationId"),
    viewId: formData.get("viewId") || undefined,
    name: formData.get("name"),
    dataSource: formData.get("dataSource"),
    config: formData.get("config"),
  });
  if (!parsed.success) return { error: "Vue analytique invalide." };
  let raw: unknown;
  try { raw = JSON.parse(parsed.data.config); } catch { return { error: "Configuration de graphique invalide." }; }
  const config = visualizationConfigSchema.safeParse(raw);
  if (!config.success) return { error: "Les paramètres du graphique sont invalides." };
  const access = await requireStudioManager(parsed.data.organizationId);
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.rpc("save_organization_visualization_view", {
    target_organization_id: parsed.data.organizationId,
    target_view_id: parsed.data.viewId ?? null,
    view_name: parsed.data.name,
    view_source: parsed.data.dataSource,
    view_config: config.data,
    make_default: false,
  });
  if (error || !data) return { error: "Enregistrement de la vue impossible." };
  revalidatePath(`/app/${parsed.data.organizationId}/analytics`);
  return { success: "Vue analytique enregistrée.", id: String(data) };
}

export async function archiveVisualizationViewAction(formData: FormData): Promise<StudioActionState> {
  const parsed = z.object({ organizationId: organizationIdSchema, viewId: z.string().uuid() }).safeParse({
    organizationId: formData.get("organizationId"), viewId: formData.get("viewId"),
  });
  if (!parsed.success) return { error: "Vue analytique invalide." };
  const access = await requireStudioManager(parsed.data.organizationId);
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.from("organization_visualization_views")
    .update({ archived_at: new Date().toISOString(), is_default: false, updated_by: (await access.supabase.auth.getUser()).data.user?.id })
    .eq("id", parsed.data.viewId).eq("organization_id", parsed.data.organizationId).is("archived_at", null)
    .select("id").maybeSingle();
  if (error || !data) return { error: "Archivage de la vue impossible." };
  revalidatePath(`/app/${parsed.data.organizationId}/analytics`);
  return { success: "Vue analytique archivée." };
}
