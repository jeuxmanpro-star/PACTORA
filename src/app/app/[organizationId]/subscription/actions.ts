"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PlatformBillingIdentityActionState = { error?: string; success?: string };
const schema = z.object({
  organizationId: z.string().uuid(),
  billingEmail: z.string().trim().email().max(254),
  legalName: z.string().trim().min(2).max(180),
  countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((value) => value.toUpperCase()),
});

export async function updatePlatformBillingIdentityAction(
  _previous: PlatformBillingIdentityActionState,
  formData: FormData,
): Promise<PlatformBillingIdentityActionState> {
  const parsed = schema.safeParse({
    organizationId: formData.get("organizationId"),
    billingEmail: formData.get("billingEmail"),
    legalName: formData.get("legalName"),
    countryCode: formData.get("countryCode"),
  });
  if (!parsed.success) return { error: "Vérifiez l’adresse e-mail, la dénomination légale et le code pays." };

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return { error: "Le service de facturation n’est pas disponible." }; }

  try {
    const { data: auth, error: authError } = await supabase.auth.getUser();
    if (authError || !auth.user) return { error: "Reconnectez-vous pour modifier l’identité de facturation." };
    const { error } = await supabase.rpc("upsert_platform_billing_account", {
      target_organization_id: parsed.data.organizationId,
      target_billing_email: parsed.data.billingEmail,
      target_legal_name: parsed.data.legalName,
      target_country_code: parsed.data.countryCode,
    });
    if (error) {
      if (error.code === "42501") return { error: "Seuls les propriétaires et administrateurs peuvent gérer la facturation PACTORA." };
      if (error.code === "22023") return { error: "Les informations de facturation transmises sont invalides." };
      return { error: "L’identité de facturation n’a pas pu être enregistrée. Réessayez." };
    }
  } catch { return { error: "Le service de facturation est momentanément indisponible." }; }

  revalidatePath("/app/" + parsed.data.organizationId + "/subscription");
  return { success: "L’identité de facturation PACTORA a été enregistrée et inscrite au journal d’audit." };
}
