"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const billingIdentitySchema = z.object({
  organizationId: z.string().uuid(),
  billingEmail: z.string().trim().email().max(254),
  legalName: z.string().trim().min(2).max(180),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
}).strict();

export type BillingIdentityActionState = { error?: string; success?: string };

export async function saveBillingIdentityAction(
  _previous: BillingIdentityActionState,
  formData: FormData,
): Promise<BillingIdentityActionState> {
  const parsed = billingIdentitySchema.safeParse({
    organizationId: formData.get("organizationId"),
    billingEmail: formData.get("billingEmail"),
    legalName: formData.get("legalName"),
    countryCode: formData.get("countryCode"),
  });
  if (!parsed.success) {
    return { error: "Vérifiez l’adresse e-mail, la dénomination légale et le code pays à deux lettres." };
  }

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { error: "Le service de facturation est momentanément indisponible." };
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return { error: "Reconnectez-vous pour modifier les informations de facturation." };

  const { error } = await supabase.rpc("upsert_platform_billing_account", {
    target_organization_id: parsed.data.organizationId,
    target_billing_email: parsed.data.billingEmail.toLowerCase(),
    target_legal_name: parsed.data.legalName,
    target_country_code: parsed.data.countryCode,
  });

  if (error) {
    if (error.code === "42501") return { error: "Seuls les propriétaires et administrateurs peuvent gérer la facturation." };
    if (error.code === "22023" || error.code === "23514") return { error: "Les informations fournies ne respectent pas les règles de facturation." };
    console.error("Platform billing identity update failed:", error.code);
    return { error: "La sauvegarde a échoué. Réessayez dans quelques instants." };
  }

  revalidatePath(`/app/${parsed.data.organizationId}/billing`);
  return { success: "Les informations de facturation ont été enregistrées." };
}
