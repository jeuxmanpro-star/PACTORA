"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/paginated-query";

const lineSchema = z.object({
  description: z.string().trim().min(1).max(500),
  quantity: z.number().positive().max(1_000_000).refine((value) => Number.isInteger(value * 1000), "La quantité ne peut pas dépasser 3 décimales."),
  unit_price_minor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  tax_rate: z.number().min(0).max(100),
});
const documentSchema = z.object({
  organizationId: z.string().uuid(),
  contactId: z.string().uuid().optional(),
  documentType: z.enum(["quote", "invoice", "proforma", "credit_note", "purchase_order", "delivery_note"]),
  issueDate: z.iso.date(),
  dueDate: z.iso.date().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().max(10000).optional(),
  lines: z.array(lineSchema).min(1).max(100),
}).superRefine((value, ctx) => {
  if (value.dueDate && value.dueDate < value.issueDate) {
    ctx.addIssue({ code: "custom", path: ["dueDate"], message: "L'échéance précède la date d'émission." });
  }
});

export interface SalesDocumentActionState { error?: string; success?: string; documentId?: string; }

export type DocumentContactOption = { id: string; display_name: string; kind: string };

export async function listDocumentContactsAction(organizationId: string): Promise<
  { contacts: DocumentContactOption[] } | { error: string }
> {
  if (!z.string().uuid().safeParse(organizationId).success) {
    return { error: "Organisation invalide." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { data: membership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("role,status")
    .eq("organization_id", organizationId)
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (membershipError || membership?.status !== "active") {
    return { error: "Vous n'avez plus accès à cette organisation." };
  }
  if (membership.role === "viewer") {
    return { error: "Votre rôle ne permet pas de créer des documents." };
  }

  const result = await fetchAllPages((from, to) => supabase
    .from("business_contacts")
    .select("id,display_name,kind")
    .eq("organization_id", organizationId)
    .is("archived_at", null)
    .order("display_name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to));

  if (result.error || !result.data) {
    return { error: "La liste des contacts n'a pas pu être chargée. Réessayez." };
  }

  return { contacts: result.data as DocumentContactOption[] };
}


export async function createSalesDocumentAction(_previous: SalesDocumentActionState, formData: FormData): Promise<SalesDocumentActionState> {
  let rawLines: unknown;
  try { rawLines = JSON.parse(String(formData.get("lines") ?? "[]")); }
  catch { return { error: "Les lignes du document sont invalides." }; }

  const parsed = documentSchema.safeParse({
    organizationId: formData.get("organizationId"),
    contactId: formData.get("contactId") || undefined,
    documentType: formData.get("documentType"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate") || undefined,
    currency: formData.get("currency"),
    notes: formData.get("notes") || undefined,
    lines: rawLines,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs du document." };

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("create_sales_document_with_lines", {
    target_organization_id: parsed.data.organizationId,
    target_contact_id: parsed.data.contactId ?? null,
    target_document_number: "AUTO",
    target_document_type: parsed.data.documentType,
    target_currency: parsed.data.currency,
    target_issue_date: parsed.data.issueDate,
    target_due_date: parsed.data.dueDate ?? null,
    target_notes: parsed.data.notes ?? null,
    target_lines: parsed.data.lines,
  });
  if (error) {
    if (error.code === "23505") return { error: "Un numéro de document identique existe déjà. Réessayez." };
    if (error.code === "42501") return { error: "Vous n'avez pas accès à cette organisation." };
    return { error: "Le document n'a pas pu être créé. Vérifiez les migrations et les données saisies." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Document enregistré. Les totaux ont été calculés et contrôlés par la base de données.", documentId: data };
}


const offlineSalesDraftPayloadSchema = z.object({
  contactId: z.string().max(36),
  documentType: z.enum(["invoice", "quote", "proforma", "purchase_order", "delivery_note"]),
  issueDate: z.string().max(10),
  dueDate: z.string().max(10),
  currency: z.string().regex(/^[A-Z]{3}$/),
  notes: z.string().max(10000),
  lines: z.array(z.object({
    description: z.string().max(500),
    quantity: z.string().max(32),
    unitPrice: z.string().max(32),
    taxRate: z.string().max(16),
  })).max(100),
}).strict();

const offlineSalesDraftSyncSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  kind: z.enum(["invoice", "quote", "proforma", "purchase_order", "delivery_note"]),
  title: z.string().trim().min(1).max(180),
  payload: offlineSalesDraftPayloadSchema,
  expectedCloudRevision: z.number().int().min(0),
}).strict();

export type CloudOfflineSalesDraft = {
  id: string;
  draft_type: "invoice" | "quote" | "proforma" | "purchase_order" | "delivery_note";
  title: string;
  payload: Record<string, unknown>;
  revision: number;
  updated_at: string;
};

export async function syncOfflineSalesDraftAction(input: unknown): Promise<
  { success: true; revision: number } | { error: string }
> {
  const parsed = offlineSalesDraftSyncSchema.safeParse(input);
  if (!parsed.success) return { error: "Le brouillon local contient des données invalides." };

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { data, error } = await supabase.rpc("sync_offline_sales_draft", {
    target_id: parsed.data.id,
    target_organization_id: parsed.data.organizationId,
    target_draft_type: parsed.data.kind,
    target_title: parsed.data.title,
    target_payload: parsed.data.payload,
    target_expected_revision: parsed.data.expectedCloudRevision,
  });
  if (error) {
    if (error.code === "40001") return { error: "Conflit de synchronisation : la copie cloud a changé. Rechargez-la avant de réessayer." };
    if (error.code === "42501") return { error: "Vous n'avez pas les droits nécessaires dans cette organisation." };
    if (error.code === "22023") return { error: "Le brouillon dépasse les limites autorisées ou son format est invalide." };
    return { error: "Le brouillon n'a pas pu être synchronisé. Réessayez lorsque la connexion sera stable." };
  }
  return { success: true, revision: Number(data) };
}

export async function listCloudOfflineSalesDraftsAction(organizationId: string): Promise<
  { drafts: CloudOfflineSalesDraft[] } | { error: string }
> {
  if (!z.string().uuid().safeParse(organizationId).success) return { error: "Organisation invalide." };
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { data, error } = await supabase.from("offline_sales_drafts")
    .select("id,draft_type,title,payload,revision,updated_at")
    .eq("organization_id", organizationId)
    .eq("user_id", authData.user.id)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) return { error: "Les brouillons cloud ne sont pas accessibles pour le moment." };
  return { drafts: (data ?? []) as CloudOfflineSalesDraft[] };
}


export async function deleteCloudOfflineSalesDraftAction(input: {
  id: string;
  organizationId: string;
}): Promise<{ success: true } | { error: string }> {
  const parsed = z.object({ id: z.string().uuid(), organizationId: z.string().uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Identifiants du brouillon invalides." };
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };
  const { data, error } = await supabase.rpc("delete_offline_sales_draft", {
    target_id: parsed.data.id,
    target_organization_id: parsed.data.organizationId,
  });
  if (error) {
    if (error.code === "42501") return { error: "Vous n'êtes plus membre de cette organisation." };
    return { error: "La suppression du brouillon cloud a échoué." };
  }
  if (!data) return { error: "Ce brouillon n'existe plus ou ne vous appartient pas." };
  return { success: true };
}
