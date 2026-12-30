"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { organizationSettingsSchema } from "@/lib/organization-settings";

export type OrganizationSettingsActionState = {
  error?: string;
  success?: string;
};

export async function updateOrganizationSettingsAction(
  _previous: OrganizationSettingsActionState,
  formData: FormData,
): Promise<OrganizationSettingsActionState> {
  const parsed = organizationSettingsSchema.safeParse({
    organizationId: formData.get("organizationId"),
    name: formData.get("name"),
    legalName: formData.get("legalName"),
    contactEmail: formData.get("contactEmail"),
    contactPhone: formData.get("contactPhone"),
    addressLine1: formData.get("addressLine1"),
    addressLine2: formData.get("addressLine2"),
    city: formData.get("city"),
    region: formData.get("region"),
    postalCode: formData.get("postalCode"),
    countryCode: formData.get("countryCode"),
    currencyCode: formData.get("currencyCode"),
    timezone: formData.get("timezone"),
    locale: formData.get("locale"),
  });

  if (!parsed.success) {
    return { error: "Certaines informations sont invalides. Vérifiez les champs signalés." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service de données n’est pas disponible." };
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour modifier les paramètres." };

  const { organizationId } = parsed.data;
  const settings = {
    name: parsed.data.name,
    legal_name: parsed.data.legalName,
    contact_email: parsed.data.contactEmail,
    contact_phone: parsed.data.contactPhone,
    address_line1: parsed.data.addressLine1,
    address_line2: parsed.data.addressLine2,
    city: parsed.data.city,
    region: parsed.data.region,
    postal_code: parsed.data.postalCode,
    country_code: parsed.data.countryCode,
    currency_code: parsed.data.currencyCode,
    timezone: parsed.data.timezone,
    locale: parsed.data.locale,
  };
  const { error } = await supabase.rpc("update_organization_settings", {
    target_organization_id: organizationId,
    settings,
  });

  if (error) {
    if (error.code === "42501") return { error: "Accès refusé : seuls les propriétaires et administrateurs peuvent modifier ces paramètres." };
    if (error.code === "22023") return { error: "Une valeur est invalide. Vérifiez notamment le fuseau horaire et les codes régionaux." };
    return { error: "La sauvegarde a échoué. Vérifiez que la migration des paramètres d’organisation est appliquée." };
  }

  revalidatePath(`/app/${organizationId}/settings`);
  revalidatePath(`/app/${organizationId}`);
  return { success: "Les paramètres de l’organisation ont été enregistrés et journalisés." };
}
