"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { contactSchema } from "@/lib/commercial";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface ContactActionState { error?: string; success?: string; }

const contactFormSchema = z.object({
  organizationId: z.string().uuid(),
  contact: contactSchema,
});

export async function createContactAction(_previous: ContactActionState, formData: FormData): Promise<ContactActionState> {
  const parsed = contactFormSchema.safeParse({
    organizationId: formData.get("organizationId"),
    contact: {
      kind: formData.get("kind"),
      displayName: formData.get("displayName"),
      email: formData.get("email") || undefined,
      phone: formData.get("phone") || undefined,
      taxIdentifier: formData.get("taxIdentifier") || undefined,
      address: formData.get("address") || undefined,
      notes: formData.get("notes") || undefined,
    },
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Vérifiez les informations du contact." };

  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return { error: "Votre session a expiré. Reconnectez-vous." };

  const { error } = await supabase.from("business_contacts").insert({
    organization_id: parsed.data.organizationId,
    kind: parsed.data.contact.kind,
    display_name: parsed.data.contact.displayName,
    email: parsed.data.contact.email || null,
    phone: parsed.data.contact.phone || null,
    tax_identifier: parsed.data.contact.taxIdentifier || null,
    address: parsed.data.contact.address || null,
    notes: parsed.data.contact.notes || null,
    created_by: authData.user.id,
  });
  if (error) return { error: error.code === "42501" ? "Vous n'avez pas accès à cette organisation." : "Le contact n'a pas pu être enregistré." };
  revalidatePath(`/app/${parsed.data.organizationId}`);
  return { success: "Contact enregistré." };
}
