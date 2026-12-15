"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const profileSchema = z.object({
  organizationId: z.string().uuid(),
  legalName: z.string().trim().min(2).max(180),
  entityType: z.enum(["individual_business","sole_proprietorship","company","association","nonprofit","public_institution","other"]),
  registrationCountry: z.string().regex(/^[A-Z]{2}$/),
  registrationNumber: z.string().trim().min(2).max(100),
  taxIdentifier: z.string().trim().max(100),
  registeredAddress: z.string().trim().min(5).max(300),
  contactEmail: z.string().trim().email().max(254),
  contactPhone: z.string().trim().max(40),
  websiteUrl: z.union([z.literal(""), z.string().url().max(300).startsWith("https://")]),
});

export type InstitutionalVerificationState = { error?: string; success?: string };

async function authorizedClient(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour continuer." as const };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin"].includes(membership.role)) {
    return { error: "Seuls le propriétaire et les administrateurs peuvent gérer le dossier institutionnel." as const };
  }
  return { supabase };
}

export async function saveInstitutionalVerificationAction(
  _previous: InstitutionalVerificationState, formData: FormData,
): Promise<InstitutionalVerificationState> {
  const parsed = profileSchema.safeParse(Object.fromEntries([
    "organizationId","legalName","entityType","registrationCountry","registrationNumber",
    "taxIdentifier","registeredAddress","contactEmail","contactPhone","websiteUrl",
  ].map((key) => [key, formData.get(key) ?? ""])));
  if (!parsed.success) return { error: "Vérifiez les informations d’identité et les formats demandés." };
  let access;
  try { access = await authorizedClient(parsed.data.organizationId); }
  catch { return { error: "Le service de données est indisponible." }; }
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.rpc("save_organization_verification_profile", {
    target_organization_id: parsed.data.organizationId,
    target_legal_name: parsed.data.legalName,
    target_entity_type: parsed.data.entityType,
    target_registration_country: parsed.data.registrationCountry,
    target_registration_number: parsed.data.registrationNumber,
    target_tax_identifier: parsed.data.taxIdentifier,
    target_registered_address: parsed.data.registeredAddress,
    target_contact_email: parsed.data.contactEmail,
    target_contact_phone: parsed.data.contactPhone,
    target_website_url: parsed.data.websiteUrl || null,
  });
  if (error) return { error: error.code === "55000" ? "Un dossier soumis ou vérifié ne peut pas être modifié directement." : "Le dossier n’a pas pu être enregistré. Vérifiez la migration institutionnelle." };
  revalidatePath(`/app/${parsed.data.organizationId}/verification`);
  return { success: data === "draft" ? "Dossier enregistré comme déclaration non vérifiée." : "Dossier enregistré." };
}

export async function submitInstitutionalVerificationAction(
  _previous: InstitutionalVerificationState, formData: FormData,
): Promise<InstitutionalVerificationState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  if (!z.string().uuid().safeParse(organizationId).success) return { error: "Organisation invalide." };
  let access;
  try { access = await authorizedClient(organizationId); }
  catch { return { error: "Le service de données est indisponible." }; }
  if ("error" in access) return { error: access.error };
  const { data, error } = await access.supabase.rpc("submit_organization_verification_profile", {
    target_organization_id: organizationId,
  });
  if (error) return { error: error.code === "P0002" ? "Enregistrez d’abord le dossier." : "La soumission n’a pas abouti. Vérifiez l’état du dossier." };
  revalidatePath(`/app/${organizationId}/verification`);
  return { success: data === "submitted" ? "Dossier transmis à l’étape de vérification Pactora. Aucune validation externe n’est encore revendiquée." : "Dossier transmis." };
}
